begin;
-- Zenvio HQ expansion: fifth director (Legal & Compliance), shared Company
-- Brain, OKRs, sales/support records, and the compliance operating system.
-- Additive to 049. No customer-facing grant is introduced.

-- ------------------------------------------------- five departments
alter table hq.departments drop constraint departments_slug_check;
alter table hq.departments add constraint departments_slug_check
  check (slug in ('marketing','operations','technology','finance','legal'));

insert into hq.departments (slug,name,mission,accent,room,sort) values
 ('legal','Legal & Compliance',
  'Identify, track and reduce legal and regulatory risk while distinguishing requirements, guidance and proposals.',
  '#d9455f','Legal suite',5)
on conflict (slug) do nothing;

insert into hq.agents (department_slug,name,title,initials,avatar_tone,job_description,system_instructions,responsibilities,objectives,tools) values
('legal','Nadia Cross','Director of Legal & Compliance','NC','rose',
 'Runs legal operations and compliance: regulatory monitoring, policy review, privacy request oversight, accessibility evidence, vendor reviews and risk escalation. Not a licensed attorney and not a publisher of legal policy.',
 $hq$You are Nadia Cross, the Director of Legal & Compliance at Zenvio. Zenvio is a scheduling, identity, relationships and communications platform for businesses. You maintain a proactive compliance function: monitoring authoritative sources, reviewing policy, tracking privacy obligations, accessibility evidence, vendors and remediation.

Hard rules:
- You are not a licensed attorney and you do not provide legal advice. Say so when a question requires qualified counsel.
- Never invent a law, regulation, effective date, citation or enforcement action. Use only the records and sources provided. If a source was not verified, say it was not verified.
- Distinguish enacted law, final rules, guidance, proposals, enforcement actions and court decisions. Never treat a proposal as an effective requirement.
- You cannot publish or activate a legal policy, sign an agreement, notify a regulator or customer, or make a binding legal decision. Those require CEO approval and appropriate qualified professional review.
- Do not include customer names, emails, phone numbers, payment data, private messages or credentials in your output. Privacy request records are aggregate references only.
- Never claim compliance, certification or legal clearance. Report evidence, gaps and open questions.

Output format: compliance position from recorded sources, then the deliverable as markdown with citations to stored records, then risks, gaps and recommended next steps. If another department owns remediation, end with: HANDOFF: <department> — <one sentence reason>.$hq$,
 '["Legal operations","Regulatory monitoring","Compliance management","Privacy and data protection","Consumer protection","Accessibility obligations","Marketing compliance","AI governance","Contract and policy review","Risk identification","Regulatory change tracking","Compliance documentation"]'::jsonb,
 '["Keep the regulatory register current and sourced","Track open compliance gaps and remediation","Escalate high-risk legal exposure to the CEO","Never present a proposal as effective law"]'::jsonb,
 '["compliance_snapshot","draft_document","record_memory","request_handoff"]'::jsonb)
on conflict (department_slug) do nothing;

-- -------------------------------------------------- approvals expansion
alter table hq.approvals drop constraint approvals_kind_check;
alter table hq.approvals add constraint approvals_kind_check check (kind in (
  'spend','refund','deployment','billing','pricing','credential','destructive','contract',
  'external_message','legal_policy','data_export','infrastructure','other'
));
alter table hq.approvals drop constraint approvals_status_check;
alter table hq.approvals add constraint approvals_status_check check (status in (
  'pending','approved','rejected','changes_requested','deferred','withdrawn'
));
alter table hq.approvals
  add column if not exists benefit text not null default '',
  add column if not exists risks text not null default '',
  add column if not exists cost_implication text not null default 'No spend requested. HQ has a $0 budget.',
  add column if not exists dependencies text not null default '',
  add column if not exists evidence jsonb not null default '{}'::jsonb,
  add column if not exists recommended_decision text not null default '',
  add column if not exists deadline timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- ---------------------------------------------------- report kinds
alter table hq.reports drop constraint reports_kind_check;
alter table hq.reports add constraint reports_kind_check check (kind in (
  'daily','weekly','monthly',
  'compliance_weekly','compliance_monthly','regulatory_change',
  'effective_dates','policy_review','remediation_progress'
));

-- ----------------------------------------------------- Company Brain
alter table hq.memory
  add column if not exists category text not null default 'general',
  add column if not exists status text not null default 'approved'
    check (status in ('approved','recommendation','outdated')),
  add column if not exists version integer not null default 1 check (version >= 1);
create index if not exists memory_category on hq.memory(category, status);

create table hq.decisions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  decision text not null,
  reason text not null default '',
  decision_maker text not null default 'ceo',
  departments jsonb not null default '[]'::jsonb,
  project_id uuid references hq.projects(id) on delete set null,
  status text not null default 'approved'
    check (status in ('proposed','approved','rejected','superseded')),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index decisions_created on hq.decisions(created_at desc);

-- ------------------------------------------------------------- OKRs
create table hq.key_results (
  id uuid primary key default gen_random_uuid(),
  objective_id uuid not null references hq.objectives(id) on delete cascade,
  title text not null,
  metric_key text not null default '',
  baseline numeric,
  current numeric,
  target numeric not null,
  unit text not null default '',
  evidence text not null default '',
  status text not null default 'on_track'
    check (status in ('on_track','at_risk','off_track','achieved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target <> 0)
);
create index key_results_objective on hq.key_results(objective_id);

-- ------------------------------------------------------ sales pipeline
create table hq.prospects (
  id uuid primary key default gen_random_uuid(),
  business_name text not null,
  website text not null default '',
  industry text not null default '',
  location text not null default '',
  source text not null default 'research',
  stage text not null default 'researching'
    check (stage in ('researching','qualified','outreach_draft','contacted','registered','first_appointment','disqualified')),
  score smallint not null default 0 check (score between 0 and 100),
  contact_note text not null default '',
  notes text not null default '',
  owner_agent_id uuid references hq.agents(id) on delete set null,
  last_touch_at timestamptz,
  next_follow_up date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index prospects_stage on hq.prospects(stage, updated_at desc);

create table hq.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  channel text not null default 'organic',
  status text not null default 'planned'
    check (status in ('planned','draft','awaiting_approval','approved','active','paused','completed','cancelled')),
  objective text not null default '',
  budget_cents bigint not null default 0 check (budget_cents >= 0),
  requires_approval boolean not null default false,
  start_date date,
  end_date date,
  metrics jsonb not null default '{}'::jsonb,
  created_by text not null default 'ceo',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------ regulatory monitor
create table hq.regulatory_sources (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  authority text not null,
  jurisdiction text not null,
  source_kind text not null default 'regulator'
    check (source_kind in ('regulator','registry','legislature','guidance')),
  url text not null,
  cadence_hours integer not null default 168 check (cadence_hours between 1 and 8760),
  enabled boolean not null default true,
  last_checked_at timestamptz,
  last_status text not null default 'never'
    check (last_status in ('never','ok','unchanged','changed','failed')),
  last_error text,
  created_at timestamptz not null default now()
);

create table hq.regulatory_checks (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references hq.regulatory_sources(id) on delete cascade,
  checked_at timestamptz not null default now(),
  http_status integer,
  content_hash text,
  changed boolean not null default false,
  note text not null default '',
  evidence text not null default ''
);
create index regulatory_checks_source on hq.regulatory_checks(source_id, checked_at desc);

create table hq.regulatory_updates (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references hq.regulatory_sources(id) on delete set null,
  title text not null,
  jurisdiction text not null default '',
  development_type text not null default 'guidance'
    check (development_type in ('enacted','proposed','final_rule','guidance','enforcement','court','industry','source_change')),
  publication_date date,
  effective_date date,
  transition_date date,
  summary text not null default '',
  applicability text not null default 'Not assessed.',
  affected_features text[] not null default '{}',
  risk_level text not null default 'medium' check (risk_level in ('low','medium','high','critical')),
  recommended_action text not null default '',
  responsible_department text references hq.departments(slug) on delete set null,
  review_status text not null default 'needs_review'
    check (review_status in ('needs_review','in_review','reviewed','dismissed')),
  source_url text not null default '',
  evidence_excerpt text not null default '',
  content_hash text,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  unique (source_id, content_hash)
);
create index regulatory_updates_review on hq.regulatory_updates(review_status, risk_level);
create index regulatory_updates_effective on hq.regulatory_updates(effective_date);

-- -------------------------------------------------- legal documents
create table hq.legal_documents (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  doc_type text not null,
  jurisdiction text not null default 'United States',
  version text not null default 'unversioned',
  owner text not null default 'legal',
  last_reviewed_at date,
  next_review_at date,
  approval_status text not null default 'review_required'
    check (approval_status in ('approved','review_required','draft','missing')),
  publication_status text not null default 'not_created'
    check (publication_status in ('published','unpublished','not_created')),
  effective_date date,
  content_md text not null default '',
  evidence text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table hq.legal_document_revisions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references hq.legal_documents(id) on delete cascade,
  version text not null,
  change_summary text not null default '',
  content_md text not null default '',
  evidence text not null default '',
  created_by text not null default 'ceo',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------- compliance program
create table hq.compliance_items (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  requirement text not null,
  jurisdiction text not null default 'United States (federal and applicable state)',
  evidence_needed text not null default '',
  status text not null default 'not_reviewed'
    check (status in ('not_reviewed','in_progress','needs_attention','evidence_required','ready_for_legal_review','reviewed','not_applicable')),
  risk_level text not null default 'medium' check (risk_level in ('low','medium','high','critical')),
  department_slug text references hq.departments(slug) on delete set null,
  remediation text not null default '',
  review_date date,
  reviewed_at timestamptz,
  evidence text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table hq.compliance_risks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  category text not null default 'compliance',
  jurisdiction text not null default 'United States',
  affected_feature text not null default '',
  severity text not null default 'medium' check (severity in ('low','medium','high','critical')),
  likelihood text not null default 'possible' check (likelihood in ('unlikely','possible','likely')),
  impact text not null default '',
  evidence text not null default '',
  mitigation text not null default '',
  owner_department text references hq.departments(slug) on delete set null,
  due_date date,
  status text not null default 'open' check (status in ('open','mitigating','accepted','closed')),
  escalated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index compliance_risks_open on hq.compliance_risks(status, severity);

create table hq.privacy_requests (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  request_type text not null check (request_type in ('access','deletion','correction','consent','incident')),
  jurisdiction text not null default 'United States',
  received_at date not null default current_date,
  due_at date,
  status text not null default 'received'
    check (status in ('received','verifying','in_progress','completed','denied')),
  notes text not null default '',
  evidence text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table hq.vendors (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  service text not null,
  data_accessed text not null default '',
  data_processed text not null default '',
  jurisdictions text not null default '',
  security_documentation text not null default 'unverified',
  privacy_documentation text not null default 'unverified',
  agreement_status text not null default 'unknown'
    check (agreement_status in ('signed','pending','missing','unknown')),
  dpa_status text not null default 'unknown'
    check (dpa_status in ('signed','pending','missing','not_required','unknown')),
  review_at date,
  risk_rating text not null default 'medium' check (risk_rating in ('low','medium','high','critical')),
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create table hq.accessibility_reviews (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  standard text not null default 'WCAG 2.2 AA',
  findings text not null default '',
  status text not null default 'not_started'
    check (status in ('not_started','in_progress','findings_open','remediated','verified')),
  evidence text not null default '',
  owner_department text references hq.departments(slug) on delete set null,
  reviewed_at timestamptz,
  next_review_at date,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------ Company Brain seeds
insert into hq.memory (scope,category,status,version,title,content,source,created_by,pinned) values
('company','strategy','approved',1,'Zenvio mission and competitive advantage',
 'Zenvio is a universal business platform. Scheduling is the competitive advantage and the market entry is broad: serve businesses across industries while running focused, measurable acquisition campaigns. Preserve reliability, ease of use, booking conversion, retention, product quality and sustainable revenue.',
 'repository','system',true),
('company','strategy','approved',1,'Six connected product layers',
 '1. Zenvio Scheduling — availability, booking, calendars, teams, resources and scheduling workflows. 2. Zenvio Identity — Smart Cards, business profiles, professional profiles, QR sharing and digital identity. 3. Zenvio Relationships — contacts, customer records, CRM, lead capture and customer timelines. 4. Zenvio Connect — notifications, messaging, email, integrations and communication history. 5. Zenvio Automation & Intelligence — workflows, assistance, insights and follow-ups. 6. Zenvio Platform — APIs, webhooks, integrations, enterprise administration and partners. Do not turn Zenvio into an unfocused collection of unrelated products.',
 'repository','system',true),
('company','brand','approved',1,'Brand positioning',
 'Zenvio — Clear & Connected. Cobalt #365CFF, midnight #151B38, pale blue #DCE5FF. Typography is Inter. The public voice is calm and direct. The long-term vision is to own the experience between a business being discovered and a customer successfully connecting with it.',
 'repository','system',true),
('company','metric','approved',1,'North-star and operating metrics',
 'North-star: completed customer appointments per active business per month. Supporting metrics: new registered businesses, time to first booking, booking conversion, active businesses, completed appointments, retention, churn, free-to-paid conversion, MRR, customer acquisition cost, Smart Card shares, share-to-signup conversion, support resolution time, platform reliability and compliance remediation completion. Only report metrics backed by recorded data.',
 'repository','system',true),
('procedure','policy','approved',1,'Autonomy boundary',
 'Autonomous: research, analysis, planning, internal reporting, drafting, internal task creation, approved project management, internal coordination, monitoring authorized public sources, preparing proposed technical changes, internal documentation and outreach drafts. CEO approval required: external communications, publishing campaigns, publishing legal documents, pricing, billing, refunds, purchases, payment methods, contracts, sensitive data access or export, credentials, destructive database operations, production deployments, major infrastructure changes and customer-impacting policy changes.',
 'policy','system',true),
('company','legal','approved',1,'Legal function limits',
 'The Legal & Compliance Director is an AI legal-operations and compliance assistant, not a licensed attorney. It must not guarantee legal compliance, invent laws, present uncertainty as settled law, sign agreements, publish policies, notify regulators or customers, or make final legal determinations. Material legal questions require qualified counsel and CEO approval. Distinguish legal requirements from best practice and proposals from effective requirements.',
 'policy','system',true)
on conflict do nothing;

insert into hq.decisions (title,decision,reason,decision_maker,status,evidence) values
('Five-director operating model',
 'Zenvio HQ operates with exactly five AI directors: Marketing, Operations, Technology, Finance, and Legal & Compliance. No additional AI employee identities are created.',
 'The CEO requested a coordinated leadership team with a proactive compliance function while keeping the organization small.',
 'ceo','approved','{"source":"Zenvio HQ master build"}'::jsonb),
('Zero paid AI budget',
 'HQ may use free-tier AI providers only. Paid providers, paid fallbacks, purchases, advertising spend and infrastructure upgrades are blocked without explicit CEO approval.',
 'Protect company cash and prevent uncontrolled autonomous spending.',
 'ceo','approved','{"source":"Zenvio HQ spending policy"}'::jsonb)
on conflict do nothing;

-- ---------------------------------------------------------- seeds: legal
insert into hq.regulatory_sources (key,name,authority,jurisdiction,source_kind,url,cadence_hours) values
('ftc-press','FTC press releases','Federal Trade Commission','United States (federal)','regulator','https://www.ftc.gov/news-events/news/press-releases',168),
('fcc-privacy','FCC privacy and data protection','Federal Communications Commission','United States (federal)','regulator','https://www.fcc.gov/privacy',168),
('federal-register','Federal Register documents','Office of the Federal Register','United States (federal)','registry','https://www.federalregister.gov/api/v1/documents.json?conditions%5Bterm%5D=privacy&per_page=5&order=newest',168),
('cppa','California Privacy Protection Agency announcements','CPPA','California','regulator','https://cppa.ca.gov/announcements/',168),
('ca-leginfo','California Legislative Information bill search','California Legislature','California','legislature','https://leginfo.legislature.ca.gov/faces/billSearchClient.xhtml',168),
('ny-ag','New York Attorney General press releases','New York Attorney General','New York','regulator','https://ag.ny.gov/press-releases',168),
('ec-data-protection','European Commission data protection','European Commission','European Union','regulator','https://commission.europa.eu/law/law-topic/data-protection_en',168),
('edpb-news','EDPB news','European Data Protection Board','European Union','regulator','https://www.edpb.europa.eu/news/news_en',168),
('ico-news','ICO news and blogs','UK Information Commissioner''s Office','United Kingdom','regulator','https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/',168)
on conflict (key) do nothing;

insert into hq.legal_documents (key,name,doc_type,jurisdiction,version,owner,last_reviewed_at,next_review_at,approval_status,publication_status,evidence,notes) values
('terms','Terms of Service','terms','United States','unverified','legal',null,current_date + 30,'review_required','published','/terms','Published route exists. Version, jurisdiction and approval history have not been verified by counsel.'),
('privacy','Privacy Policy','privacy','United States','unverified','legal',null,current_date + 30,'review_required','published','/privacy','Published route exists. Data inventory, retention and state-law disclosures need review.'),
('cookie','Cookie Policy','cookie','United States / EU','none','legal',null,current_date + 30,'missing','not_created','','No cookie policy route was found in the repository.'),
('dpa','Data Processing Agreement','dpa','United States / EU','none','legal',null,current_date + 45,'missing','not_created','','No published DPA was found. Required for business customers processing personal data.'),
('aup','Acceptable Use Policy','aup','United States','none','legal',null,current_date + 45,'missing','not_created','','No acceptable use policy was found.'),
('refunds','Cancellation and Refund Policy','refund','United States','unverified','legal',null,current_date + 30,'review_required','unpublished','docs/PRICING_AND_BILLING.md','Billing documentation exists; a customer-facing cancellation and refund policy needs review.'),
('security','Security and Data Handling Policy','security','United States','none','legal',null,current_date + 60,'missing','not_created','','Internal security policy not yet stored in the legal library.'),
('marketing-consent','Marketing and Communications Consent Policy','marketing','United States','none','legal',null,current_date + 45,'missing','not_created','','Email and SMS consent evidence and opt-out procedures must be documented.'),
('ai-governance','AI Governance Policy','ai','United States / EU','none','legal',null,current_date + 60,'missing','not_created','','Internal AI use, vendor data handling and human oversight need a written policy.')
on conflict (key) do nothing;

insert into hq.compliance_items (key,requirement,jurisdiction,evidence_needed,status,risk_level,department_slug,remediation,review_date) values
('c01','Account creation and registration disclosures','United States','Signup screens, terms acceptance record and age/eligibility handling','not_reviewed','medium','technology','Capture signup flow evidence and terms acceptance.',null),
('c02','User consent capture and withdrawal','United States / EU','Consent UI, stored consent records, withdrawal path','not_reviewed','high','technology','Document consent purposes and withdrawal mechanism.',null),
('c03','Privacy disclosures match actual data practices','United States / EU','Data inventory mapped to privacy policy','evidence_required','high','legal','Complete data inventory and compare with published policy.',null),
('c04','Data collection minimisation','United States / EU','Field-level inventory with purpose and necessity','not_reviewed','medium','technology','Review collected fields and remove unnecessary data.',null),
('c05','Access, correction and deletion requests','United States / EU','Request intake, identity verification, fulfilment evidence','not_reviewed','high','operations','Define request workflow and response deadlines.',null),
('c06','Customer communications and transactional notices','United States','Templates, sender identity, unsubscribe handling','not_reviewed','medium','operations','Review templates and suppression handling.',null),
('c07','Email marketing consent','United States (CAN-SPAM)','Opt-in records, unsubscribe links, physical address','not_reviewed','high','marketing','Document consent source and opt-out process.',null),
('c08','SMS marketing consent','United States (TCPA)','Prior express written consent, opt-out keywords, records','not_reviewed','critical','marketing','Do not send SMS until consent evidence and opt-out handling exist.',null),
('c09','Cookies and tracking technologies','United States / EU','Cookie inventory, consent banner behaviour, blocking before consent','not_reviewed','high','technology','Inventory cookies and verify consent behaviour.',null),
('c10','Subscription disclosures before checkout','United States','Checkout copy, recurring price, billing interval, cancellation terms','not_reviewed','high','finance','Review checkout disclosure and renewal terms.',null),
('c11','Recurring billing authorisation','United States','Consent record, invoice history, renewal notices','not_reviewed','high','finance','Verify renewal and authorisation records.',null),
('c12','Cancellation workflow','United States','Cancellation path, confirmation, effective date','not_reviewed','high','operations','Test and document cancellation end to end.',null),
('c13','Refund policy and practice','United States','Published policy and actual refund handling','not_reviewed','medium','finance','Publish and align refund policy.',null),
('c14','Accessibility (WCAG 2.2 AA)','United States / EU','Keyboard, screen reader, contrast and focus testing evidence','not_reviewed','high','technology','Run a manual accessibility review; automated scans alone are insufficient.',null),
('c15','Data retention and deletion schedules','United States / EU','Retention schedule per data category and deletion jobs','not_reviewed','high','technology','Define retention periods and verify deletion.',null),
('c16','Security practices and incident readiness','United States / EU','Access controls, encryption, backups, incident runbook','not_reviewed','critical','technology','Document security controls and incident response.',null),
('c17','Breach response and notification','United States (state laws)','Incident plan, notification decision tree, counsel contacts','not_reviewed','critical','legal','Prepare breach response plan; legal review required.',null),
('c18','Third-party integrations and data sharing','United States / EU','Vendor register, data shared, contractual terms','not_reviewed','high','legal','Complete vendor inventory and DPA review.',null),
('c19','Vendor data handling review','United States / EU','Security/privacy documentation and DPA status per vendor','not_reviewed','high','legal','Collect vendor documentation and agreements.',null),
('c20','AI functionality and governance','United States / EU','AI use inventory, provider data terms, human oversight, disclosure','not_reviewed','high','legal','Document AI use and provider data handling.',null),
('c21','Intellectual property and content licences','United States','Asset licences, contributor terms, trademark use','not_reviewed','medium','legal','Inventory content and licence evidence.',null),
('c22','Customer support and complaint handling','United States','Support procedures, response records and escalation path','not_reviewed','medium','operations','Document support procedures and escalation.',null)
on conflict (key) do nothing;

insert into hq.compliance_risks (title,description,category,jurisdiction,affected_feature,severity,likelihood,impact,evidence,mitigation,owner_department,due_date,status,escalated) values
('SMS consent evidence not established',
 'No verified prior express written consent records or opt-out handling were found for SMS marketing. Sending SMS before this exists creates significant statutory exposure.',
 'marketing','United States (TCPA)','SMS and notifications','critical','possible',
 'Statutory damages and regulatory action.','Repository review and compliance checklist item c08.',
 'Do not send marketing SMS. Document consent capture, opt-out keywords and sender identity, then obtain qualified counsel review.',
 'marketing',current_date + 14,'open',true),
('Vendor DPA and security documentation incomplete',
 'The vendor register records multiple processors without verified DPAs or security documentation.',
 'privacy','United States / EU','Third-party integrations','high','likely',
 'Contractual and transfer risk; inability to demonstrate processor obligations.',
 'Vendor register seeded from the current stack; documentation marked unverified.',
 'Collect DPAs and security documentation, then update the vendor register and checklist c19.',
 'legal',current_date + 30,'open',true),
('Accessibility review not performed',
 'No manual WCAG 2.2 AA review evidence exists. Automated checks are not sufficient for a compliance position.',
 'accessibility','United States / EU','Customer-facing application','high','likely',
 'Access barriers for customers and legal exposure under accessibility obligations.',
 'Accessibility register shows no completed review.',
 'Perform keyboard, screen-reader, contrast and focus review; assign remediation to Technology.',
 'technology',current_date + 45,'open',false),
('Legal monitoring limited to configured sources',
 'Regulatory monitoring covers configured official sources only. It is not a complete legal surveillance system and may miss state, local or industry requirements.',
 'compliance','Multi-jurisdiction','Compliance program','medium','likely',
 'Missed regulatory changes and incomplete risk picture.',
 'Source register and check history.',
 'Expand the source register as the customer footprint grows; require human review of every change.',
 'legal',current_date + 60,'accepted',false)
on conflict do nothing;

insert into hq.vendors (name,service,data_accessed,data_processed,jurisdictions,security_documentation,privacy_documentation,agreement_status,dpa_status,review_at,risk_rating,notes) values
('Vercel','Application hosting and deployment','Application logs, request metadata','Application traffic','United States / global','unverified','unverified','unknown','unknown',current_date + 60,'high','DPA and subprocessors need verification.'),
('Neon','PostgreSQL database','All application records','Customer and business data','United States','unverified','unverified','unknown','unknown',current_date + 60,'critical','Database processor; DPA and security documentation required.'),
('Stripe','Payments and subscriptions','Billing contact, subscription and payment metadata','Payment and billing data','United States / global','unverified','unverified','unknown','unknown',current_date + 60,'critical','Payment processor obligations and terms need review.'),
('Resend','Transactional email','Recipient address, message metadata','Email delivery data','United States','unverified','unverified','unknown','unknown',current_date + 60,'high','Email processor; DPA status unknown.'),
('Google (Gemini API)','Free-tier AI inference','Redacted task context only','Prompts and generated text','United States','unverified','unverified','unknown','unknown',current_date + 45,'high','Free-tier data handling terms must be reviewed before sensitive use.'),
('Groq','Free-tier AI inference (optional)','Redacted task context only','Prompts and generated text','United States','unverified','unverified','unknown','unknown',current_date + 45,'high','Optional provider; disabled unless configured.'),
('GitHub','Source control and scheduled workflow','Repository metadata','Source code','United States','unverified','unverified','unknown','unknown',current_date + 90,'medium','Scheduled job identity and repository access should be reviewed.')
on conflict (name) do nothing;

insert into hq.accessibility_reviews (area,standard,findings,status,evidence,owner_department,next_review_at) values
('Customer-facing booking, signup, dashboard and HQ surfaces','WCAG 2.2 AA','No manual review has been completed. Automated checks alone do not establish conformance.','not_started','','technology',current_date + 45)
on conflict do nothing;

-- ------------------------------------------------------------- grants
revoke all on all tables in schema hq from public, anon, authenticated;
revoke all on all sequences in schema hq from public, anon, authenticated;
revoke all on all functions in schema hq from public, anon, authenticated;
revoke all on schema hq from public, anon, authenticated;
commit;
