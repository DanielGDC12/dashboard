"use server";

import { requireUser } from "@/lib/auth/dal";
import { consultarCep, type ConsultaCep } from "@/lib/mapa/ceps";

/** Busca do mapa: o CEP tem entrega na VTEX? Onde fica? */
export async function consultarCepAction(cep: string): Promise<ConsultaCep | null> {
  await requireUser();
  return consultarCep(String(cep ?? "").slice(0, 12));
}
