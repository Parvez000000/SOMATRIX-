/** Public catalogue DTOs. Only fields safe to show to anyone. */
export interface PublicServiceDTO {
  id: string;
  slug: string;
  name: string;
  description: string;
  defaultDurationMinutes: number;
  feeGuidanceMinPaise: number | null;
  feeGuidanceMaxPaise: number | null;
}

export interface AdminServiceDTO extends PublicServiceDTO {
  visibilityRule: "ALWAYS" | "NEEDS_APPROVED_PRACTITIONER";
  isActive: boolean;
  sortOrder: number;
  /** Whether the service is currently shown to the public. */
  isPubliclyListed: boolean;
}

export interface PublicConcernDTO {
  id: string;
  slug: string;
  label: string;
  defaultServiceSlug: string | null;
}

export interface CoverageCheckDTO {
  covered: boolean;
  locality: string | null;
}
