import { notFound } from "next/navigation";
import { HqApp } from "@/components/hq/hq-app";
import { isDepartmentSlug } from "@/lib/hq/registry";

export default async function HqDepartmentPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isDepartmentSlug(slug)) notFound();
  return <HqApp view="department" department={slug} />;
}
