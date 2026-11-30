export const ROLE_OPTIONS = ['admin', 'supervisor', 'crew'] as const;
export type Role = (typeof ROLE_OPTIONS)[number];
export const LOCATION_TYPES = [
	'building',
	'repository',
	'satellite repository',
	'vehicle',
	'compartment',
	'cabinet',
	'bag',
	'insert',
	'bin',
	'safe',
	'equipment'
] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];
export const AGENCY_CODE_RE = /^[a-z0-9]{2,12}$/;
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{0,29}$/;
export const PASSWORD_MIN = 6;

export function normalizeCode(v: string): string {
	return v.trim().toLowerCase();
}
export function normalizeUser(v: string): string {
	return v.trim().toLowerCase();
}
