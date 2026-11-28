import { getHealth } from "@/api/system/health.api";
export default async function HealthPage() {
  return <pre>{JSON.stringify(await getHealth(), null, 2)}</pre>;
}
