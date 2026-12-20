import { AdminDashboard } from "@/components/admin-dashboard";
import { getSupabaseServerClient } from "@/lib/supabase-server";

export default async function AdminPage() {
  const client = await getSupabaseServerClient();
  const role = client ? (await client.rpc("current_admin_role")).data : null;
  return <AdminDashboard role={role ?? null} />;
}
