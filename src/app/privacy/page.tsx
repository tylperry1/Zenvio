import { LegalDocumentView } from "@/components/legal-document-view";
import { privacyPolicy } from "@/lib/legal/documents";

export const metadata = { title: "Privacy Policy" };

export default function Page() {
  return <LegalDocumentView doc={privacyPolicy} />;
}
