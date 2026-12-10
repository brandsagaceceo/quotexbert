"use client";

import { useParams } from "next/navigation";
import ContractorFinances from "@/components/contractor/ContractorFinances";

export default function ContractorPrivateProjectFinancesPage() {
  const { id } = useParams<{ id: string }>();
  return <ContractorFinances id={id} isPrivateProject />;
}
