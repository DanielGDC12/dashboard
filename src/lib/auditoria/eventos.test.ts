import { test } from "node:test";
import assert from "node:assert/strict";
import { EVENTOS, GRUPOS, descreverEvento, eventosDoGrupo, limparBusca } from "./eventos.ts";

test("ação de administrador separa quem fez de quem foi afetado", () => {
  const r = descreverEvento("user_updated", "ana@x.com", {
    by: "adm@x.com",
    changes: { role: { de: "atendimento", para: "logistica" }, is_admin: { de: false, para: true } },
  });
  assert.equal(r.quem, "adm@x.com");
  assert.equal(r.afetado, "ana@x.com");
  assert.equal(r.detalhe, "perfil: Atendimento → Logística · administrador: não → sim");
});

test("evento do próprio usuário não tem afetado", () => {
  const r = descreverEvento("logout", "ana@x.com", {});
  assert.equal(r.quem, "ana@x.com");
  assert.equal(r.afetado, null);
});

test("publicação leva o número da versão, a vigência e distingue o reenvio", () => {
  const r = descreverEvento("publicacao_enviada", "g@x.com", { publicacaoId: 7, aplicarAPartirDe: "2026-12-28" });
  assert.equal(r.publicacaoId, 7);
  assert.equal(r.detalhe, "Passa a valer em 28/12/2026");
  assert.equal(descreverEvento("publicacao_enviada", "g@x.com", { publicacaoId: 7, reprocesso: true }).titulo, "Versão reenviada");
});

test("permissão negada vira alerta com o motivo", () => {
  const r = descreverEvento("permissao_negada", "a@x.com", { permissao: "publicar", role: "logistica" });
  assert.equal(r.alerta, true);
  assert.match(r.detalhe ?? "", /Gestão/);
});

test("evento desconhecido e metadata nula não quebram", () => {
  assert.equal(descreverEvento("algo_novo", null, null).titulo, "algo_novo");
});

test("todo evento está em um dos filtros", () => {
  assert.equal(GRUPOS.flatMap((g) => eventosDoGrupo(g.key)).length, Object.keys(EVENTOS).length);
});

test("a busca não deixa passar sintaxe de filtro", () => {
  assert.equal(limparBusca('Ana@X.com",event.eq.(a)%'), "ana@x.comevent.eq.a");
});
