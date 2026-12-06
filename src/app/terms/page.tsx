import { LegalDocumentView } from "@/components/legal-document-view";
import { termsOfService } from "@/lib/legal/documents";

export const metadata = { title: "Terms of Service" };

export default function Page() {
  return <LegalDocumentView doc={termsOfService} />;
}
