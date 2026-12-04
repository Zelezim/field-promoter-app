-- Roles and job titles. Access depends only on profiles.role (promoter, manager, seller).
-- job_title is a free label for the header ("Route analyst"); when empty the app shows one name per role.

alter table public.profiles
  add column if not exists job_title text
  check (job_title is null or char_length(job_title) between 1 and 60);

comment on column public.profiles.job_title is
  'Display only. Never used by a policy; access comes from profiles.role.';
