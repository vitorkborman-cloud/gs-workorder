import { supabase } from "@/lib/supabase";

const MAX_WIDTH = 1200;

/** Reduz a foto (largura máx. 1200 px, JPEG 0,7) antes de enviar — mesma regra do RDO v2. */
export async function comprimirImagem(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const escala = Math.min(1, MAX_WIDTH / img.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error("Falha ao comprimir imagem"))), "image/jpeg", 0.7)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Comprime e envia para o bucket rdo-photos; devolve o caminho gravado. */
export async function enviarFotoRdo(projectId: string, data: string, file: File): Promise<string> {
  const blob = await comprimirImagem(file);
  const path = `${projectId}/${data || "rascunho"}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}.jpg`;
  const { error } = await supabase.storage.from("rdo-photos").upload(path, blob, { contentType: "image/jpeg" });
  if (error) throw error;
  return path;
}

export function urlFotoRdo(storagePath: string): string {
  return supabase.storage.from("rdo-photos").getPublicUrl(storagePath).data.publicUrl;
}
