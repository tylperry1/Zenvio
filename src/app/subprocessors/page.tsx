import { LegalDocumentView } from "@/components/legal-document-view";
import { subprocessors } from "@/lib/legal/documents";

export const metadata = { title: "Subprocessors and Data Retention" };

export default function Page() {
  return <LegalDocumentView doc={subprocessors} />;
}
