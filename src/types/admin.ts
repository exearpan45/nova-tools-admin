export type AdminSection =
  | 'dashboard'
  | 'control-room'
  | 'tools'
  | 'categories'
  | 'analytics'
  | 'search-console'
  | 'ratings'
  | 'inbox'
  | 'cms'
  | 'seo'
  | 'public-audit'
  | 'settings'
  | 'security'
  | 'integrations'
  | 'operations'
  | 'notifications'
  | 'error-center'
  | 'profile'
  | 'deployments'
  | 'daily-report';

export interface OwnerProfile {
  email: string;
  name: string;
  authMode: 'supabase' | 'env_passcode' | 'local_claim';
  expiresAt: number;
}

export interface AuthStatusResponse {
  supabaseConfigured: boolean;
  envPasscodeConfigured: boolean;
  localOwnerClaimed: boolean;
  setupRequired: boolean;
  authMode: 'supabase' | 'env_passcode' | 'local_claim';
  ownerEmailHint: string;
}

export interface IntegrationState {
  provider: 'supabase' | 'github' | 'vercel' | 'ga4' | 'gsc' | 'resend';
  label: string;
  optional?: boolean;
  status: 'connected' | 'partially_connected' | 'not_configured' | 'permission_denied' | 'temporarily_unavailable';
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
  availableOperations: string[];
  missingPermissions: string[];
  setupInstructions: string[];
}

export interface EnvVarDescriptor {
  name: string;
  requiredAtStartup: boolean;
  optional: boolean;
  scope: 'server' | 'client';
  feature: string;
  configured: boolean;
}

export interface NovaTool {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  suite: string;
  keywords: string[];
  icon: string;
  popular: boolean;
  featured: boolean;
  isLocal: boolean;
  requiresServer: boolean;
  seoTitle: string;
  seoDescription: string;
  whatItDoesCount: number;
  faqsCount: number;
  relatedSlugs: string[];
  status: 'active' | 'disabled' | 'archived';
  visible: boolean;
  hasPendingOverride: boolean;
  pendingPatch?: Record<string, unknown>;
  implementationStatus?: string;
  registryVersion?: string | null;
  route?: string;
  version?: string;
  updated_at?: string;
  lastUpdated: string;
}

export interface NovaCategory {
  id: string;
  name: string;
  description: string;
  icon: string;
  accentColor: string;
  sortOrder: number;
  visible: boolean;
  toolCount: number;
  isCustom: boolean;
}

export interface AuditLogEntry {
  id: string;
  actor_id: string;
  action: string;
  target_type: string;
  target_id: string;
  result: 'success' | 'denied' | 'failed';
  safe_metadata: string;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'error';
  related_type: string | null;
  related_id: string | null;
  status: 'unread' | 'read' | 'archived';
  created_at: string;
}

export interface AnalyticsPayload {
  configured: boolean;
  optional?: boolean;
  measurementId: string;
  reportingNote?: string;
  error: string | null;
  totals?: {
    totalUsers: number;
    activeUsers: number;
    sessions: number;
    pageViews: number;
    engagementRate: number;
  };
  previousTotals?: {
    totalUsers: number;
    activeUsers: number;
    sessions: number;
    pageViews: number;
    engagementRate: number;
  } | null;
  comparisonAvailable?: boolean;
  dailySeries?: Array<{ date: string; activeUsers: number; pageViews: number; sessions: number }>;
  topPages?: Array<{ path: string; pageViews: number; activeUsers: number }>;
  devices?: Array<{ category: string; sessions: number }>;
  sources?: Array<{ channel: string; sessions: number }>;
  countries?: Array<{ country: string; sessions: number; users: number }>;
  events?: Array<{ name: string; count: number; users: number }>;
  landingPages?: Array<{ path: string; sessions: number; activeUsers: number; bounceRate: number }>;
}

export interface ContactReply {
  id: string;
  message_id: string;
  subject: string;
  body: string;
  sent_by: string;
  provider: string;
  provider_message_id: string | null;
  delivery_status: 'sent' | 'failed' | 'queued';
  error_detail: string | null;
  created_at: string;
}

export interface ContactInternalNote {
  id: string;
  note: string;
  author: string;
  created_at: string;
}

export interface ContactReplyTemplate {
  id: string;
  name: string;
  category: string;
  subject: string;
  body: string;
}

export interface ContactHistoryItem {
  id: string;
  ticket_id: string;
  subject: string;
  category: string;
  status: 'unread' | 'read' | 'archived';
  created_at: string;
  message: string;
}

export interface ContactMessage {
  id: string;
  ticket_id: string;
  category: string;
  subject: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  tags: string[];
  internal_notes: ContactInternalNote[];
  customer_history: ContactHistoryItem[];
  sender_name: string;
  sender_email: string;
  message: string;
  status: 'unread' | 'read' | 'archived';
  delivery_status: string;
  replied_at: string | null;
  created_at: string;
  replies: ContactReply[];
}

export interface ContentRevision {
  id: string;
  content_id: string;
  revision_number: number;
  title: string;
  body: string;
  status: string;
  editor: string;
  created_at: string;
}

export interface ContentItem {
  id: string;
  title: string;
  slug: string;
  content_type: 'announcement' | 'changelog' | 'page' | 'guide';
  body: string;
  excerpt: string;
  status: 'draft' | 'published' | 'unpublished';
  featured: boolean;
  author: string;
  published_commit_sha: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
  revisions: ContentRevision[];
}

export interface PublicAuditFinding {
  id: string;
  area: string;
  severity: 'critical' | 'warning' | 'info' | 'pass';
  title: string;
  fileOrUrl: string;
  detail: string;
  recommendation: string;
}
