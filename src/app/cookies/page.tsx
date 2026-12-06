import { LegalDocumentView } from "@/components/legal-document-view";
import { cookiePolicy } from "@/lib/legal/documents";

export const metadata = { title: "Cookie and Tracking Policy" };

export default function Page() {
  return <LegalDocumentView doc={cookiePolicy} />;
}
