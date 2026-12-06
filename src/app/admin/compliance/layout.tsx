import "../admin.css";
import "./compliance.css";
import { AdminFrame } from "@/components/admin-frame";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <AdminFrame view="compliance" label="Compliance Center">
      {children}
    </AdminFrame>
  );
}
