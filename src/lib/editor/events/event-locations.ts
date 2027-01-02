// Wiki venues are editorial labels, not save IDs. Use a game key only where
// it names the same place. Several homes and individual rooms share a map,
// and a failed download can leave the game labels unavailable.
const venues: readonly [venue: string, french: string, gameId?: string][] = [
	["Alex's House", "Maison d’Alex"],
	["Backwoods", "Forêt inexploitée", "Backwoods"],
	["Beach", "Plage de Pélican", "Beach"],
	["Bus Stop", "Arrêt de bus", "BusStop"],
	["Caroline's Sunroom", "Véranda de Caroline"],
	["Cindersap Forest", "Forêt Sève-Cendreuse", "Forest"],
	["Clinic", "Clinique", "Hospital"],
	["Elliott's House", "Cabane d’Elliott"],
	["Farm", "Ferme", "Farm"],
	["Farmhouse", "Maison de ferme", "FarmHouse"],
	["Haley & Emily's House", "Maison de Haley et Emily"],
	["Island Hut", "Hutte de la jungle", "IslandHut"],
	["Island North", "Nord de l’île", "IslandNorth"],
	["Island South", "Sud de l’île", "IslandSouth"],
	["Island West", "Ouest de l’île", "IslandWest"],
	["Leah's House", "Maison de Leah"],
	["Lewis's House", "Maison de Lewis"],
	["Marnie's Ranch", "Ferme de Marnie", "AnimalShop"],
	["Mines", "Mines", "Mine"],
	["Mountain", "Montagnes", "Mountain"],
	["Museum", "Musée", "ArchaeologyHouse"],
	["Oasis", "Oasis", "SandyHouse"],
	["Pam & Penny's House", "Maison de Pam et Penny"],
	["Pam & Penny's Trailer", "Caravane de Pam et Penny"],
	["Pierre's General Store", "Magasin général de Pierre", "SeedShop"],
	["Qi's Nut Room", "Chambre des noix de Monsieur Qi", "QiNutRoom"],
	["Railroad", "Voie ferrée", "Railroad"],
	["Robin's Carpenter Shop", "Scierie de Robine"],
	["Sam's House", "Maison de Sam"],
	["Sebastian's Room", "Chambre de Sebastian"],
	["Secret Woods", "Forêt secrète", "Woods"],
	["Sewers", "Égouts", "Sewer"],
	["Spa Pool", "Piscine du spa"],
	["Stardrop Saloon", "Saloon du fruit Étoilé", "Saloon"],
	["Town", "Pélican Ville", "Town"],
	["Willy's Boat", "Le bateau de Willy", "BoatTunnel"],
	["Wizard's Tower", "Tour du sorcier", "WizardHouse"],
];

// Index the exact same caption for bilingual search and for the visible
// heading. Never change the English key used for grouping and pagination.
export function frenchEventVenues(
	names: Readonly<Record<string, string>>,
): ReadonlyMap<string, string> {
	return new Map(
		venues.map(([venue, fallback, id]) => [
			venue,
			(id === undefined ? undefined : names[id]) ?? fallback,
		]),
	);
}

// These four character names differ in the French event summaries.
// Keep the wiki's original keys for group identity and portrait assets.
export const frenchCharacters = new Map([
	["Dwarf", "Nain"],
	["Leo", "Léo"],
	["Robin", "Robine"],
	["Wizard", "Sorcier"],
]);
