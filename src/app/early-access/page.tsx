import { permanentRedirect } from "next/navigation";

// Early access is closed: Zenvio is open and takes subscriptions, so an old
// interest-list link sends people to the real registration flow.
export default function Page() {
  permanentRedirect("/sign-up");
}
