internal sealed class ContractResolver(Catalog catalog)
{
	private readonly Metadata metadata = new(catalog);
	private readonly Dictionary<string, ObjectContract> objects = new(StringComparer.Ordinal);
	private readonly HashSet<string> active = [];
	private readonly HashSet<string> known = [];

	public CompilationContract Resolve(string root)
	{
		// Discover the whole reachable graph before selecting variants. Includes on
		// one owner can authorize a subtype used by another owner later in traversal.
		var queue = new Queue<string>();
		var seen = new HashSet<string>();
		queue.Enqueue(root);
		while (queue.TryDequeue(out var id))
		{
			if (!seen.Add(id) || !metadata.Types.TryGetValue(id, out var type)) continue;
			if (type.Kind == "object" && !type.CustomXml) known.Add(id);
			foreach (var attribute in type.Attributes.Where(a => a.Type == Metadata.Xml + "XmlIncludeAttribute"))
			{
				var included = Metadata.Include(attribute, id);
				metadata.Require(included);
				known.Add(included);
				queue.Enqueue(included);
			}
			if (type.BaseType is { } parent) queue.Enqueue(parent);
			if (type.ElementType is { } item) queue.Enqueue(item);
			foreach (var argument in type.GenericArguments) queue.Enqueue(argument);
			foreach (var member in type.Members) queue.Enqueue(member.Type);
		}
		Visit(root);
		return new(objects[root], objects.Values.OrderBy(o => o.Id, StringComparer.Ordinal).ToList());
	}
	private void Visit(string id)
	{
		// Back edges retain the CLR ID in their value contract. Emission supplies
		// lazy references; recursively expanding an active type would never finish.
		if (objects.ContainsKey(id) || !active.Add(id)) return;
		var type = metadata.Require(id);
		if (type.Kind != "object" || type.CustomXml)
			throw new InvalidDataException($"{id}: expected an ordinary object");
		var names = metadata.Names(id);
		var variants = known.Append(id).Distinct()
			.Where(candidate => metadata.Types.TryGetValue(candidate, out var t)
				&& t.Kind == "object" && !t.IsAbstract && !t.CustomXml
				&& metadata.Assignable(candidate, id))
			.Order(StringComparer.Ordinal).ToList();
		if (variants.Count == 0)
			throw new InvalidDataException($"{id}: no known concrete variants");
		var members = new HashSet<string>();
		var slots = new HashSet<string>();
		var fields = new List<FieldContract>();
		// Keep the catalog's member order: it is XmlSerializer's element order, and
		// the encoder writes fields in this sequence. The game's setters can depend on
		// earlier siblings, so sorting here would change what the game loads.
		foreach (var member in type.Members)
		{
			if (!members.Add(member.Name))
				throw new InvalidDataException($"{id}.{member.Name}: duplicate member");
			var field = Field(member, id + "." + member.Name);
			if (member.Name == "$type" || field.XmlName == "$type")
				throw new InvalidDataException($"{id}: $type is reserved for polymorphism");
			if (!slots.Add((field.Placement == "attribute" ? "@" : "") + field.XmlName))
				throw new InvalidDataException($"{id}.{member.Name}: duplicate XML mapping");
			fields.Add(field);
		}
		foreach (var variant in variants)
			if (variant != id) Visit(variant);
		// Concrete objects and boxed scalars share a QName space under System.Object.
		// Reject collisions during compilation instead of guessing at runtime.
		var qnames = new HashSet<(string, string)>();
		if (id == "System.Object")
			foreach (var (scalar, name) in Metadata.Scalars) qnames.Add((scalar == "System.Guid" ? "http://microsoft.com/wsdl/types/" : Metadata.Xsd, name));
		foreach (var variant in variants)
		{
			var identity = metadata.Names(variant);
			if (!qnames.Add((identity.Namespace, identity.Type)))
				throw new InvalidDataException($"{id}: ambiguous XML type {identity.Type}");
		}
		objects.Add(id, new(id, names.Root, names.Type, names.Namespace, type.IsAbstract, variants, fields));
		active.Remove(id);
	}
	private static void Validate(AttributeRecord attribute, string path)
	{
		if (attribute.Type is not (Metadata.Xml + "XmlElementAttribute" or Metadata.Xml + "XmlAttributeAttribute" or Metadata.Xml + "XmlArrayAttribute" or Metadata.Xml + "XmlArrayItemAttribute" or Metadata.Xml + "XmlEnumAttribute"))
			throw new InvalidDataException($"{path}: unsupported attribute {attribute.Type}");
		foreach (var (key, argument) in attribute.NamedArguments)
		{
			var value = Metadata.Unwrap(argument);
			// These are the reviewed defaults/overrides supported by the runtime.
			// A new annotation must gain an explicit representation, not be ignored.
			if (key == "Namespace" && (value is null || value is "")) continue;
			if (key == "Form" && value is long form && (form == 0 || form == 2)) continue;
			if (key == "IsNullable" && value is false) continue;
			if (key == "NestingLevel" && value is long level && level == 0) continue;
			if (key is "ElementName" or "AttributeName" or "TypeName" or "Name" && value is string) continue;
			throw new InvalidDataException($"{path}: unsupported {attribute.Type}.{key}={value}");
		}
		if (attribute.ConstructorArguments.Any(a => a.Type == "System.Type"))
			throw new InvalidDataException($"{path}: explicit item/element type overrides are unsupported");
	}
	private FieldContract Field(MemberRecord member, string path)
	{
		foreach (var attr in member.Attributes) Validate(attr, path);
		// Item annotations configure children inside a wrapper; they are not an
		// additional mapping for the member itself. Repeated siblings have no wrapper.
		var outer = member.Attributes.Where(a => a.Type != Metadata.Xml + "XmlArrayItemAttribute").ToArray();
		if (outer.Length > 1)
			throw new InvalidDataException($"{path}: multiple XML mappings are unsupported");
		var mapping = outer.FirstOrDefault();
		var attribute = mapping?.Type == Metadata.Xml + "XmlAttributeAttribute";
		var name = Metadata.Name(mapping, attribute ? "AttributeName" : "ElementName", member.Name);
		Metadata.PlainName(name);
		var record = metadata.Types.GetValueOrDefault(member.Type);
		if (member.Type == "System.Byte[]" || System.Text.RegularExpressions.Regex.IsMatch(member.Type, @"\[[,]+\]$"))
			throw new InvalidDataException($"{path}: binary/multidimensional arrays are unsupported");
		if (record?.Kind == "collection" && !record.CustomXml)
		{
			if (attribute)
				throw new InvalidDataException($"{path}: collection cannot be an attribute");
			var items = member.Attributes.Where(a => a.Type == Metadata.Xml + "XmlArrayItemAttribute").ToArray();
			if (items.Length > 1 || record.ElementType is null)
				throw new InvalidDataException($"{path}: ambiguous collection item mapping");
			// Network dictionaries enumerate their one serializable dictionary snapshot,
			// not individual entries. Likewise NetFarmerRef exposes one nullable ID.
			// Keep that XML wrapper in the codec without exposing an extra editor array.
			// Since 1.6.9 SaveGame stores several dictionaries as SaveablePair<K,V>[]
			// with [XmlArrayItem("item")]. Each pair holds one-element key/value arrays,
			// so the XML is exactly SerializableDictionary's <item><key>…</key><value>…
			// layout. Reuse the dictionary codec so editors keep { key, value } entries.
			if (mapping?.Type != Metadata.Xml + "XmlElementAttribute"
				&& Metadata.Name(items.FirstOrDefault(), "ElementName", "") == "item"
				&& SaveablePair(record.ElementType, path) is { } pair)
				return new(member.Name, name, "element", Dictionary(pair.Key, pair.Value, null, path));
			var maxItems = MaximumItems(record);
			ValueContract value;
			if (record.GenericDefinition == "Netcode.NetNullableEnum`1")
			{
				// This reviewed wrapper writes Enum.ToString labels, bypassing XmlEnum
				// aliases. An empty item means null; absence means zero items.
				if (record.ElementType != "System.String" || record.GenericArguments.Count != 1)
					throw new InvalidDataException($"{path}: invalid nullable enum metadata");
				value = Value(record.GenericArguments[0], path, true);
				if (value.Kind != "enum")
					throw new InvalidDataException($"{path}: nullable enum wrapper requires an enum");
				value = value with { NullableText = true };
			}
			else value = Value(record.ElementType, path);
			if (mapping?.Type == Metadata.Xml + "XmlElementAttribute")
			{
				if (items.Length != 0)
					throw new InvalidDataException($"{path}: XmlArrayItem requires a wrapped collection");
				return new(member.Name, name, "repeated", value, MaxItems: maxItems);
			}
			var itemName = Metadata.Name(items.FirstOrDefault(), "ElementName", metadata.ItemName(record.ElementType));
			Metadata.PlainName(itemName);
			value = CollectionItem(record.ElementType, value, Metadata.Named(items.FirstOrDefault(), "IsNullable") is not false);
			return new(member.Name, name, "collection", value, itemName, maxItems);
		}
		if (member.Attributes.Any(a => a.Type is Metadata.Xml + "XmlArrayAttribute" or Metadata.Xml + "XmlArrayItemAttribute"))
			throw new InvalidDataException($"{path}: array annotation on non-collection");
		var result = Value(member.Type, path);
		if (attribute && result.Kind is not ("scalar" or "enum"))
			throw new InvalidDataException($"{path}: element values cannot be XML attributes");
		return new(member.Name, name, attribute ? "attribute" : "element", result);
	}
	// Dictionary entries use <item><key><K/></key><value><V/></value></item>, whether
	// written by SerializableDictionary or by a SaveablePair array. `comparison`
	// names the runtime's string-key policy; null means plain value equality.
	private ValueContract Dictionary(string keyId, string valueId, string? comparison, string path)
	{
		var key = Value(keyId, path + ".key");
		string? identity = comparison;
		if (key.Kind == "object")
		{
			// Equality is implemented by the runtime's reviewed comparer, not by
			// arbitrary XML/object equality. Ensure its expected fields still exist.
			var fields = keyId switch
			{
				"StardewValley.FarmerPair" => new[] { ("Farmer1", "System.Int64"), ("Farmer2", "System.Int64") },
				"Microsoft.Xna.Framework.Vector2" => [("X", "System.Single"), ("Y", "System.Single")],
				_ => throw new InvalidDataException($"{path}: dictionary object key requires a registered identity: {keyId}")
			};
			var keyType = metadata.Require(keyId);
			if (keyType.BaseType != "System.ValueType" || keyType.IsAbstract || keyType.Members.Count != fields.Length || fields.Any(f => !keyType.Members.Any(m => m.Name == f.Item1 && m.Type == f.Item2)))
				throw new InvalidDataException($"{path}: registered key identity no longer matches {keyId}");
			identity = keyId;
		}
		else if (key.Kind is not ("scalar" or "enum")) throw new InvalidDataException($"{path}: unsupported dictionary key");
		// The game's string value serializer can write a nil payload (e.g. modData).
		// Keep it distinct from an empty string. Dictionary keys still require a value.
		var value = Value(valueId, path + ".value");
		if (valueId == "System.String") value = new("nullable", Value: value);
		return new("dictionary", Key: key, Value: value, KeyName: metadata.ItemName(keyId, true), ValueName: metadata.ItemName(valueId, true), KeyIdentity: identity);
	}
	// Recognize a SaveablePair<K,V> entry type and return its key and value types.
	// Its XML equals a dictionary entry only while it holds exactly the one-element
	// key/value arrays reviewed here; any other shape is not treated as a dictionary.
	private (string Key, string Value)? SaveablePair(string id, string path)
	{
		var type = metadata.Types.GetValueOrDefault(id);
		if (type?.GenericDefinition != "StardewValley.Util.SaveablePair`2") return null;
		if (type.GenericArguments is not [var keyId, var valueId] || type.Members.Count != 2
			|| !type.Members.Any(m => m.Name == "key" && m.Type == keyId + "[]" && m.Attributes.Count == 0)
			|| !type.Members.Any(m => m.Name == "value" && m.Type == valueId + "[]" && m.Attributes.Count == 0))
			throw new InvalidDataException($"{path}: SaveablePair no longer matches the reviewed key/value layout");
		return (keyId, valueId);
	}
	private int? MaximumItems(TypeRecord type)
	{
		// Older catalogs predate the explicit bound for NetEnum's one string value.
		var maximum = type.GenericDefinition == "Netcode.NetEnum`1" ? 1 : type.MaxItems;
		var seen = new HashSet<string>();
		for (var current = type; current is not null; current = current.BaseType is { } parent ? metadata.Types.GetValueOrDefault(parent) : null)
		{
			if (!seen.Add(current.Id)) throw new InvalidDataException($"{type.Id}: cyclic collection inheritance");
			// Catalogs need not contain the Netcode assembly's unexposed base types.
			// Recognize the reviewed snapshot contract from that base ID as well.
			if (current.GenericDefinition is "Netcode.NetDictionary`5" or "Netcode.NetFieldDictionary`5"
				|| current.BaseType?.StartsWith("Netcode.NetDictionary`5[", StringComparison.Ordinal) == true
				|| current.BaseType?.StartsWith("Netcode.NetFieldDictionary`5[", StringComparison.Ordinal) == true)
				maximum = 1;
		}
		return type.Id is "StardewValley.Network.NetFarmerRef" or "StardewValley.Network.OverlaidDictionary" ? 1 : maximum;
	}
	private ValueContract CollectionItem(string id, ValueContract value, bool allowNil = true)
	{
		// Wrapped reference items carry null slots; direct XmlElement repetitions
		// have a different default. CLR value types never acquire implicit nulls.
		var reference = id == "System.String" || value.Kind is "array" or "dictionary" or "inventory" || value.Kind == "object" && metadata.Types.GetValueOrDefault(id)?.BaseType != "System.ValueType";
		return allowNil && value.Kind != "nullable" && reference ? new("nullable", Value: value) : value;
	}
	private ValueContract Value(string id, string path, bool clrEnum = false, HashSet<string>? sequences = null)
	{
		// Built-ins are terminal, even when no separate record is present in a
		// hand-authored test catalog. Every other value needs inspected metadata.
		if (Metadata.Scalars.ContainsKey(id)) return new("scalar", Type: id);
		var type = metadata.Require(id);
		if (type.Kind == "nullable")
		{
			if (type.GenericDefinition != "System.Nullable`1" || type.GenericArguments.Count != 1 || type.GenericArguments[0] == id || metadata.Types.GetValueOrDefault(type.GenericArguments[0])?.Kind == "nullable")
				throw new InvalidDataException($"{path}: invalid nullable metadata");
			var inner = Value(type.GenericArguments[0], path);
			if (inner.Kind is not ("scalar" or "enum"))
				throw new InvalidDataException($"{path}: nullable requires scalar or enum");
			return new("nullable", Value: inner);
		}
		if (metadata.SequenceItem(type) is { } item)
		{
			sequences = sequences is null ? [] : new(sequences);
			if (!sequences.Add(id) || id == "System.Byte[]")
				throw new InvalidDataException($"{path}: recursive/binary array metadata is unsupported");
			return new("array", Item: CollectionItem(item, Value(item, path + "[]", sequences: sequences)), ItemName: metadata.ItemName(item));
		}
		if (type.CustomXml)
		{
			// Enumerable custom serializers do not use ordinary collection XML.
			// Only reviewed payload layouts may cross this boundary.
			if (id == "StardewValley.Inventories.Inventory")
			{
				if (type.ElementType != "StardewValley.Item")
					throw new InvalidDataException($"{path}: invalid inventory payload");
				return new("inventory", Item: Value(type.ElementType, path + ".slots"));
			}
			// StatsDictionary (1.6.15) keeps its base class's XML and string-key
			// comparer, but merges duplicate keys while loading instead of failing.
			// The runtime's "statsDictionary" policy reproduces that merge, which
			// only knows how to add the numeric value types the game allows.
			var stats = type.GenericDefinition == "StardewValley.StatsDictionary`1";
			var insensitive = stats || type.GenericDefinition == "StardewValley.SerializableDictionaryWithCaseInsensitiveKeys`1";
			if (insensitive || type.GenericDefinition == "StardewValley.SerializableDictionary`2")
			{
				if (type.GenericArguments.Count != (insensitive ? 1 : 2))
					throw new InvalidDataException($"{path}: invalid dictionary generic metadata");
				if (stats && type.GenericArguments[0] is not ("System.Int32" or "System.UInt32" or "System.Int64"))
					throw new InvalidDataException($"{path}: StatsDictionary value type {type.GenericArguments[0]} has no reviewed merge");
				var keyId = insensitive ? "System.String" : type.GenericArguments[0];
				var comparison = stats ? "statsDictionary" : insensitive ? "ordinalIgnoreCase" : null;
				return Dictionary(keyId, type.GenericArguments[^1], comparison, path);
			}
			throw new InvalidDataException($"{path}: unsupported custom XML serializer {id}");
		}
		if (type.Kind == "object")
		{
			Visit(id);
			return new("object", Type: id);
		}
		if (type.Kind != "enum" || type.Attributes.Count != 0)
			throw new InvalidDataException($"{path}: unsupported value type {id}");
		var labels = new List<string>();
		foreach (var member in type.Members)
		{
			if (member.Attributes.Count > 1 || member.Attributes.Any(a => a.Type != Metadata.Xml + "XmlEnumAttribute"))
				throw new InvalidDataException($"{path}: unsupported enum annotations");
			foreach (var a in member.Attributes) Validate(a, path);
			labels.Add(clrEnum ? member.Name : Metadata.Name(member.Attributes.FirstOrDefault(), "Name", member.Name));
		}
		if (labels.Count == 0 || labels.Distinct().Count() != labels.Count)
			throw new InvalidDataException($"{path}: empty or ambiguous enum");
		return new("enum", Type: id, Labels: labels);
	}
}
