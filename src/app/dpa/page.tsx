import { LegalDocumentView } from "@/components/legal-document-view";
import { dataProcessingAgreement } from "@/lib/legal/documents";

export const metadata = { title: "Data Processing Addendum" };

export default function Page() {
  return <LegalDocumentView doc={dataProcessingAgreement} />;
}
