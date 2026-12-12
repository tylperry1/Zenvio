begin;
-- On-demand conversations.
--
-- A CEO message is a durable request: it has its own identifier, it can be
-- repeated safely (duplicate protection), and the reply is stored against the
-- task that produced it. Nothing here changes existing rows.

alter table hq.tasks add column if not exists request_id text;
alter table hq.messages add column if not exists request_id text;

create unique index if not exists tasks_request_id_unique
  on hq.tasks(request_id) where request_id is not null;

create unique index if not exists messages_request_id_unique
  on hq.messages(thread_key, request_id) where request_id is not null;

create index if not exists messages_task_id
  on hq.messages(task_id) where task_id is not null;
commit;
