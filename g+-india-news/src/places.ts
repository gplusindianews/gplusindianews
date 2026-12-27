import list from "./india.json";

// Every current Indian state/UT and district.
// Source: india-regions by TheMapsDaily (themapsdaily.com), CC BY 4.0, compiled
// from Census and Local Government Directory records; official districts only,
// plus the cities Asansol, Bardhaman and Durgapur the app already uses.

export type Place = { id: string; name: string };
type RawState = { id: string; name: string; districts: string[][] };

const RAW = list as RawState[];
export const STATES: Place[] = RAW.map(({ id, name }) => ({ id, name }));
const DISTRICTS = new Map<string, Place[]>(RAW.map((s) => [s.id, s.districts.map(([id, name]) => ({ id, name }))]));
const OWNER = new Map<string, { state: Place; name: string }>();
for (const s of RAW) for (const [id, name] of s.districts) OWNER.set(id, { state: { id: s.id, name: s.name }, name });

export const districtsOf = (stateId: string): Place[] => DISTRICTS.get(stateId) ?? [];
export const stateName = (id: string): string => STATES.find((s) => s.id === id)?.name ?? "";
export const districtName = (id: string): string => OWNER.get(id)?.name ?? id;
export const stateOfDistrict = (id: string): string => OWNER.get(id)?.state.id ?? "";
