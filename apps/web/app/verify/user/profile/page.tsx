import { getUserProfile } from "@/api/user/profile.api";
export default async function UserProfilePage() {
  return <pre>{JSON.stringify(await getUserProfile(), null, 2)}</pre>;
}
