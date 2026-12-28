/** Allowed values for status/type columns. Stored as `text` + CHECK so the sets can evolve. */

export const IMPORT_STATUSES = ["pending", "imported", "flagged"] as const;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

export const IDENTITY_STATUSES = ["verified", "provisional", "merged"] as const;
export type IdentityStatus = (typeof IDENTITY_STATUSES)[number];

export const ALIAS_TYPES = ["kunya", "nasab", "laqab", "ism", "variant"] as const;
export type AliasType = (typeof ALIAS_TYPES)[number];

export const VERIFICATION_STATUSES = ["verified", "unverified", "unresolved"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const RESOLUTION_STATUSES = ["resolved", "unresolved", "ambiguous"] as const;
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number];

export const RELATIONSHIP_TYPES = ["TRANSMITTED_FROM"] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
