-- =============================================================================
-- Painel de Entregas · assinaturas só para leitura, sem dados pessoais
--
-- Decisão (08/12/2026): o painel não gere assinaturas. Ele lê da VTEX
-- (Subscriptions API v3) só o necessário para o impacto e os KPIs e publica
-- apenas regras de frete. Ficam FORA do banco: nome, e-mail, telefone, número,
-- complemento, customerId, pagamento e itens/preço.
--
-- O que muda:
--  - cliente, endereco e pedido_ciclo deixam de existir;
--  - assinatura guarda o CEP-8 da entrega e a rua resolvida no nosso cadastro;
--  - plano e frequência vêm da VTEX (periodicidade + intervalo);
--  - impacto_assinatura perde status_aviso (avisar cliente é gestão de assinatura);
--  - assinatura passa a ser só leitura para os usuários do painel: quem grava é
--    a sincronização (service role).
-- =============================================================================

alter type public.status_assinatura add value if not exists 'EXPIRADA';   -- VTEX EXPIRED
alter type public.status_assinatura add value if not exists 'INCOMPLETA'; -- VTEX MISSING

alter table public.assinatura
  add column cep             char(8) check (cep ~ '^[0-9]{8}$'),
  add column rua_id          bigint references public.rua(id),
  add column tipo_endereco   varchar(12) not null default 'residential'
    check (tipo_endereco in ('residential', 'pickup')),
  add column plano_id        varchar(120),
  add column periodicidade   varchar(10) check (periodicidade in ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')),
  add column intervalo       smallint check (intervalo > 0),
  add column pula_proximo    boolean not null default false,
  add column ultimo_ciclo    date,
  add column sincronizado_em timestamptz;

-- Dados existentes (seed fictício): CEP e rua vêm do endereço antigo.
update public.assinatura a
set cep = e.cep, rua_id = e.rua_id
from public.endereco e
where e.id = a.endereco_id;

update public.assinatura
set periodicidade = case frequencia when 'MENSAL' then 'MONTHLY' else 'WEEKLY' end,
    intervalo     = case frequencia when 'QUINZENAL' then 2 else 1 end
where periodicidade is null;

drop index if exists public.assinatura_endereco_idx;
alter table public.assinatura
  drop column endereco_id,
  drop column cliente_id;

create index assinatura_rua_idx on public.assinatura(rua_id);
create index assinatura_cep_idx on public.assinatura(cep);

drop table public.pedido_ciclo;
drop table public.endereco;
drop table public.cliente;
drop type  public.status_pedido;

alter table public.impacto_assinatura drop column status_aviso;
drop type public.status_aviso;

comment on table public.assinatura is
  'Cópia de leitura das assinaturas da VTEX, sem dados pessoais. Gravada só pela sincronização (service role).';
comment on column public.assinatura.vtex_subscription_id is
  'ID da assinatura na VTEX: referência para o Atendimento localizar o cliente no admin da VTEX.';
comment on column public.assinatura.cep is
  'CEP-8 do endereço de entrega (Master Data AD, só o campo postalCode). Nulo em retirada ou CEP não encontrado.';
comment on column public.assinatura.rua_id is
  'Rua do nosso cadastro com o mesmo CEP. Nulo quando o CEP não está no território.';
comment on column public.assinatura.dia_entrega is
  'Dia ISO (1=seg … 7=dom). WEEKLY: purchaseDay da VTEX; demais: dia da semana do próximo ciclo.';
comment on column public.assinatura.frequencia is
  'Rótulo do plano: SEMANAL | QUINZENAL | MENSAL | OUTRA (derivado de periodicidade + intervalo).';

-- Resumo de cada sincronização (contagens, sem dados de assinatura) para a tela 09.
alter table public.sincronizacao add column resumo jsonb;

-- Usuários do painel só leem assinaturas.
drop policy if exists assinatura_allowed_users on public.assinatura;
revoke insert, update, delete on public.assinatura from authenticated;
create policy assinatura_leitura on public.assinatura
  for select to authenticated using (public.is_allowed_user());
