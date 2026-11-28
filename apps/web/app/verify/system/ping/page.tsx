import { pingRequest, postPing } from "@/api/system/ping.api";
export default async function PingPage() {
  return (
    <>
      <pre>{JSON.stringify(pingRequest, null, 2)}</pre>
      <pre>{JSON.stringify(await postPing(), null, 2)}</pre>
    </>
  );
}
