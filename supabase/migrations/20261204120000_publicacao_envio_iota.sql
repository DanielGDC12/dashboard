-- =============================================================================
-- Painel de Entregas · envios para o Iota.Hub
--
-- Uma publicação gera, por tentativa, 1 chamada ao POST /freight e N chamadas
-- ao POST /subscription/update (uma por lote). O DER previa 1 linha por
-- tentativa; aqui cada chamada vira uma linha.
-- =============================================================================

alter table public.publicacao_envio
  add column endpoint    text not null default 'freight'
    check (endpoint in ('freight', 'subscription/update')),
  add column lote_pagina int  not null default 0,   -- 0 = frete; 1..N = lote de assinaturas
  add column duracao_ms  int;

alter table public.publicacao_envio
  drop constraint if exists publicacao_envio_publicacao_id_tentativa_key;

create unique index publicacao_envio_chamada_uq
  on public.publicacao_envio (publicacao_id, tentativa, endpoint, lote_pagina);

comment on column public.publicacao_envio.endpoint is
  'Endpoint do API Provider mantiqueira no Iota.Hub chamado nesta linha.';
comment on column public.publicacao_envio.lote_pagina is
  '0 para o frete; número da página para cada lote de assinaturas.';
