"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";

// A lista de perfis descritivos vive na página do projeto (seção "Perfis").
export default function SoloListRedirect() {
  const params = useParams();
  const router = useRouter();
  useEffect(() => {
    router.replace(`/projetos/${params.id}#perfis`);
  }, [params.id, router]);
  return null;
}
