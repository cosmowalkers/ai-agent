import { getCatalogList } from "@/api/catalog/list.api";
export default async function CatalogListPage() {
  return <pre>{JSON.stringify(await getCatalogList(), null, 2)}</pre>;
}
