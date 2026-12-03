import { SetMetadata } from "@nestjs/common";

export const SELF_REGISTER_SCOPE_KEY = "self_register_scope";
export type SelfRegisterScope = "form:read" | "submission:write";

export const RequireSelfRegisterScope = (scope: SelfRegisterScope) =>
  SetMetadata(SELF_REGISTER_SCOPE_KEY, scope);
