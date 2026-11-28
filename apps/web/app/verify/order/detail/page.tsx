import { getOrderDetail } from "@/api/order/detail.api";
export default async function OrderDetailPage() {
  return <pre>{JSON.stringify(await getOrderDetail(), null, 2)}</pre>;
}
