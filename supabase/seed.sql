-- Primeiro(s) usuário(s) da whitelist. Ajuste os e-mails antes de rodar.
insert into public.allowed_users (email, full_name, role, is_admin)
values
  ('daniel.carvalho@agenciafg.com.br', 'Administrador', 'gestao', true)
on conflict (email) do nothing;
