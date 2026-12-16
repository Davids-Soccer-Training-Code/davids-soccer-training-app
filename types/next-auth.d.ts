import "next-auth";
import "next-auth/jwt";

type LoginKind = "parent" | "staff";

declare module "next-auth" {
  interface User {
    kind?: LoginKind;
    ownerId?: number;
    loginId?: number;
    isAdmin?: boolean;
    mustFinishSetup?: boolean;
  }

  interface Session {
    user?: {
      // "parent:<crmParentId>" or "staff:<staffId>". Only a logged-in marker;
      // never a database id.
      id?: string;
      name?: string | null;
      email?: string | null;
      image?: string | null;
      kind?: LoginKind;
      crmParentId?: number | null;
      staffId?: number | null;
      loginId?: number;
      isAdmin?: boolean;
      mustFinishSetup?: boolean;
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    kind?: LoginKind;
    ownerId?: number;
    loginId?: number;
    isAdmin?: boolean;
    mustFinishSetup?: boolean;
    checkedAt?: number;
    authTime?: number;
    revoked?: boolean;
  }
}
