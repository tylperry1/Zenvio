import { LegalDocumentView } from "@/components/legal-document-view";
import { smsTerms } from "@/lib/legal/documents";

export const metadata = { title: "SMS and Communications Terms" };

export default function Page() {
  return <LegalDocumentView doc={smsTerms} />;
}
