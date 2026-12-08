import type { SupportedLanguage } from "@/lib/i18n/types";

export type StoreRole = "OWNER" | "MANAGER" | "STAFF";
export type MembershipStatus = "INVITED" | "ACTIVE" | "REVOKED";

export interface ProfileRecord {
  id: string;
  display_name: string;
  phone: string | null;
  preferred_language: SupportedLanguage;
  created_at: string;
  updated_at: string;
}

export interface StoreRecord {
  id: string;
  slug: string;
  name: string;
  owner_profile_id: string;
  phone: string | null;
  address_text: string | null;
  upi_vpa: string | null;
  currency: string;
  timezone: string;
  is_open: boolean;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoreMembershipSummary {
  membershipId: string;
  role: StoreRole;
  status: MembershipStatus;
  store: StoreRecord;
}

export interface MerchantMeContext {
  user: {
    id: string;
    email: string | null;
  };
  profile: ProfileRecord | null;
  memberships: StoreMembershipSummary[];
  activeStore: StoreMembershipSummary | null;
}
