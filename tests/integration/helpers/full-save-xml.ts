// Tests of real import can pass these bytes straight to the production codec.
// Decoded fixture consumers use full-save.ts to reuse the prepared snapshot.
export { default as fullSaveXml } from "../../TestSave?raw";
