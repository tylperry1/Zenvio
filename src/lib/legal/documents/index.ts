import type { LegalDocument } from "../types";
import { termsOfService } from "./terms";
import { privacyPolicy } from "./privacy";
import { cookiePolicy } from "./cookies";
import { smsTerms } from "./sms";
import { dataProcessingAgreement } from "./dpa";
import { subprocessors } from "./subprocessors";

/** Published order for the legal center. */
export const LEGAL_DOCUMENTS: LegalDocument[] = [
  termsOfService,
  privacyPolicy,
  cookiePolicy,
  smsTerms,
  dataProcessingAgreement,
  subprocessors,
];

export function legalDocument(slug: string): LegalDocument | undefined {
  return LEGAL_DOCUMENTS.find((doc) => doc.slug === slug);
}

/** Versions accepted when an account is created. */
export const ACCEPTED_AT_SIGNUP = {
  terms: termsOfService.version,
  privacy: privacyPolicy.version,
} as const;

export { termsOfService, privacyPolicy, cookiePolicy, smsTerms, dataProcessingAgreement, subprocessors };
