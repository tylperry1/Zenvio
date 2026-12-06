import Link from "next/link";
import { Logo } from "@/components/icons";
import { LEGAL_DOCUMENTS } from "@/lib/legal/documents";

export const metadata = { title: "Legal center" };

export default function Page() {
  return (
    <main className="legal-page">
      <Link href="/" aria-label="Zenvio home">
        <Logo />
      </Link>
      <h1>Legal center</h1>
      <p>
        Every policy that applies to Zenvio, with the version and effective date in force. Policies are versioned: a
        material change gets a new version and an effective date, and the version you accepted is recorded with a
        timestamp. Earlier versions are available on request from{" "}
        <a href="mailto:hello@gozenvio.com">hello@gozenvio.com</a>.
      </p>
      <table className="legal-table">
        <thead>
          <tr>
            <th scope="col">Document</th>
            <th scope="col">Version</th>
            <th scope="col">Effective</th>
          </tr>
        </thead>
        <tbody>
          {LEGAL_DOCUMENTS.map((doc) => (
            <tr key={doc.slug}>
              <td>
                <Link href={`/${doc.slug}`}>{doc.title}</Link>
              </td>
              <td>{doc.version}</td>
              <td>{doc.effective}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2 id="choices">Your choices</h2>
      <ul>
        <li>
          <Link href="/privacy-choices">Analytics consent and privacy choices</Link> — accept or decline analytics, change
          your choice, and clear your visitor identifier.
        </li>
        <li>
          <Link href="/privacy-request">Privacy request form</Link> — access, correction, deletion, portability, or an
          appeal.
        </li>
        <li>
          Text messages: reply STOP to any message. Share the word START to restore transactional and appointment
          messages. See the <Link href="/sms-terms">SMS and Communications Terms</Link>.
        </li>
      </ul>
      <h2 id="questions">Questions</h2>
      <p>
        Contact <a href="mailto:hello@gozenvio.com">hello@gozenvio.com</a>. These documents describe how Zenvio works;
        they are not legal advice to you, and where a document requires review by qualified counsel in your jurisdiction
        you should obtain it.
      </p>
      <Link href="/">← Back to Zenvio</Link>
    </main>
  );
}
