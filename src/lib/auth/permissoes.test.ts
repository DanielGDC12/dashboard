import { test } from "node:test";
import assert from "node:assert/strict";
import { pode, rotuloRevisao, type Papel, type Permissao } from "./permissoes.ts";

const TODAS: Permissao[] = ["editar", "publicar", "gerenciar_usuarios", "ver_auditoria"];
const permitidas = (p: Papel) => TODAS.filter((x) => pode(p, x));

test("Gestão edita e publica, mas não gerencia usuários", () => {
  assert.deepEqual(permitidas({ role: "gestao", isAdmin: false }), ["editar", "publicar"]);
});

test("Logística só edita", () => {
  assert.deepEqual(permitidas({ role: "logistica", isAdmin: false }), ["editar"]);
});

test("Atendimento só consulta", () => {
  assert.deepEqual(permitidas({ role: "atendimento", isAdmin: false }), []);
});

test("Administrador pode tudo, em qualquer perfil", () => {
  for (const role of ["gestao", "logistica", "atendimento"] as const) assert.deepEqual(permitidas({ role, isAdmin: true }), TODAS);
});

test("o link do rascunho não promete publicar a quem não publica", () => {
  assert.equal(rotuloRevisao({ role: "gestao", isAdmin: false }), "Revisar e publicar");
  assert.equal(rotuloRevisao({ role: "logistica", isAdmin: false }), "Revisar");
  assert.equal(rotuloRevisao({ role: "atendimento", isAdmin: false }), "Ver alterações");
});
