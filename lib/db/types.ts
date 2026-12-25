import type { PassRecord } from "@/lib/product-pass/model";

export type WorkspaceRole = "admin" | "member";
export type ProjectStatus = "draft" | "active" | "completed" | "archived";
export type ReviewCadence = "weekly" | "biweekly" | "final_only" | "custom";
export type ReviewRoundStatus =
  | "planned"
  | "active"
  | "completed"
  | "closed"
  | "cancelled";
export type ReviewAssignmentStatus =
  | "pending"
  | "submitted"
  | "overdue"
  | "skipped";
export type NotificationType =
  | "invite"
  | "round_started"
  | "review_reminder"
  | "overdue_reminder"
  | "admin_overdue_summary"
  | "report_ready"
  | "linkedin_post_summary"
  | "content_idea_assigned"
  | "content_idea_markup"
  | "content_idea_changes_done"
  | "content_idea_comment"
  | "content_idea_over_limit"
  | "content_idea_discarded"
  | "content_idea_restored"
  | "product_pass"
  | "talent_application";
export type TicketStatus = "backlog" | "assigned" | "in_progress" | "in_review" | "done";
export type TicketReviewStatus = "pending_review" | "verified" | "disputed";
export type LinearLinkSource = "auto_identifier" | "auto_semantic" | "manual";
export type ContentPlatform = "any" | "instagram" | "linkedin" | "x" | "youtube" | "facebook" | "blog" | "newsletter";
export type ContentIdeaStatus = "idea" | "feedback" | "approved" | "in_progress" | "posted" | "discarded";
export type ContentAttachmentKind = "image" | "pdf" | "link";

type Json = string | number | boolean | null | { [key: string]: Json } | Json[];

export type Database = {
  public: {
    Tables: {
      product_pass_apps: {
        Row: PassRecord & { workspace_id: string };
        Insert: Omit<PassRecord, "updated_at"> & { workspace_id: string };
        Update: Partial<Omit<PassRecord, "updated_at" | "slug">>;
      };
      product_pass_mail: {
        Row: { workspace_id: string; sent_on: string };
        Insert: { workspace_id: string; sent_on: string };
        Update: never;
      };
      workspaces: {
        Row: {
          id: string;
          name: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["workspaces"]["Insert"]>;
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          email: string;
          avatar_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name?: string | null;
          email: string;
          avatar_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
      };
      workspace_members: {
        Row: {
          id: string;
          workspace_id: string;
          user_id: string;
          role: WorkspaceRole;
          status: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          user_id: string;
          role?: WorkspaceRole;
          status?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["workspace_members"]["Insert"]>;
      };
      invites: {
        Row: {
          id: string;
          workspace_id: string;
          email: string;
          role: WorkspaceRole;
          token: string;
          status: string;
          invited_by: string;
          accepted_by: string | null;
          expires_at: string;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          email: string;
          role?: WorkspaceRole;
          token: string;
          status?: string;
          invited_by: string;
          accepted_by?: string | null;
          expires_at: string;
          accepted_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["invites"]["Insert"]>;
      };
      projects: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          description: string | null;
          status: ProjectStatus;
          cadence: ReviewCadence;
          reviews_per_person: number;
          review_due_hours: number;
          start_date: string;
          end_date: string;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          description?: string | null;
          status?: ProjectStatus;
          cadence?: ReviewCadence;
          reviews_per_person?: number;
          review_due_hours?: number;
          start_date: string;
          end_date: string;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["projects"]["Insert"]>;
      };
      project_members: {
        Row: {
          id: string;
          project_id: string;
          user_id: string;
          role_label: string | null;
          is_active: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          user_id: string;
          role_label?: string | null;
          is_active?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["project_members"]["Insert"]>;
      };
      review_rounds: {
        Row: {
          id: string;
          project_id: string;
          title: string;
          round_number: number;
          scheduled_start_at: string;
          due_at: string;
          status: ReviewRoundStatus;
          started_at: string | null;
          completed_at: string | null;
          closed_at: string | null;
          created_at: string;
          ai_overall_summary: string | null;
          ai_member_summaries: Json | null;
          ai_role_weights: Json | null;
        };
        Insert: {
          id?: string;
          project_id: string;
          title: string;
          round_number: number;
          scheduled_start_at: string;
          due_at: string;
          status?: ReviewRoundStatus;
          started_at?: string | null;
          completed_at?: string | null;
          closed_at?: string | null;
          created_at?: string;
          ai_overall_summary?: string | null;
          ai_member_summaries?: Json | null;
          ai_role_weights?: Json | null;
        };
        Update: Partial<Database["public"]["Tables"]["review_rounds"]["Insert"]>;
      };
      review_assignments: {
        Row: {
          id: string;
          round_id: string;
          reviewer_id: string;
          reviewee_id: string;
          status: ReviewAssignmentStatus;
          reminder_count: number;
          last_reminded_at: string | null;
          submitted_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          round_id: string;
          reviewer_id: string;
          reviewee_id: string;
          status?: ReviewAssignmentStatus;
          reminder_count?: number;
          last_reminded_at?: string | null;
          submitted_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["review_assignments"]["Insert"]>;
      };
      review_responses: {
        Row: {
          id: string;
          assignment_id: string;
          strengths: string;
          improvements: string;
          communication_rating: number;
          reliability_rating: number;
          ownership_rating: number;
          execution_quality_rating: number | null;
          collaboration_rating: number | null;
          technical_quality_rating: number | null;
          problem_solving_rating: number | null;
          leadership_rating: number | null;
          system_design_rating: number | null;
          learning_growth_rating: number | null;
          specific_example: string;
          private_note: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["review_responses"]["Row"], "id" | "created_at" | "updated_at"> & {
          id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["review_responses"]["Insert"]>;
      };
      notification_logs: {
        Row: {
          id: string;
          workspace_id: string | null;
          project_id: string | null;
          round_id: string | null;
          assignment_id: string | null;
          recipient_email: string;
          type: NotificationType;
          status: string;
          provider_message_id: string | null;
          error_message: string | null;
          sent_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["notification_logs"]["Row"], "id" | "sent_at"> & {
          id?: string;
          sent_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["notification_logs"]["Insert"]>;
      };
      audit_logs: {
        Row: {
          id: string;
          workspace_id: string | null;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["audit_logs"]["Row"], "id" | "created_at"> & {
          id?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["audit_logs"]["Insert"]>;
      };
      tickets: {
        Row: {
          id: string;
          workspace_id: string;
          title: string;
          description: string | null;
          assigned_to: string | null;
          status: TicketStatus;
          progress_percent: number;
          due_date: string | null;
          claimed_progress_percent: number | null;
          verified_progress_percent: number | null;
          review_status: TicketReviewStatus | null;
          reviewer_id: string | null;
          reviewed_at: string | null;
          review_notes: string | null;
          linked_meeting_id: string | null;
          linear_issue_id: string | null;
          linear_issue_identifier: string | null;
          linear_issue_url: string | null;
          linear_link_source: LinearLinkSource | null;
          linear_link_confidence: number | null;
          linear_linked_at: string | null;
          linear_linked_by: string | null;
          linear_match_checked_at: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          title: string;
          description?: string | null;
          assigned_to?: string | null;
          status?: TicketStatus;
          progress_percent?: number;
          due_date?: string | null;
          claimed_progress_percent?: number | null;
          verified_progress_percent?: number | null;
          review_status?: TicketReviewStatus | null;
          reviewer_id?: string | null;
          reviewed_at?: string | null;
          review_notes?: string | null;
          linked_meeting_id?: string | null;
          linear_issue_id?: string | null;
          linear_issue_identifier?: string | null;
          linear_issue_url?: string | null;
          linear_link_source?: LinearLinkSource | null;
          linear_link_confidence?: number | null;
          linear_linked_at?: string | null;
          linear_linked_by?: string | null;
          linear_match_checked_at?: string | null;
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["tickets"]["Insert"]>;
      };
      linear_integration_settings: {
        Row: {
          workspace_id: string;
          linear_team_ids: string[];
          suggest_threshold: number;
          updated_at: string;
        };
        Insert: {
          workspace_id: string;
          linear_team_ids?: string[];
          suggest_threshold?: number;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["linear_integration_settings"]["Insert"]>;
      };
      ticket_review_settings: {
        Row: {
          workspace_id: string;
          default_reviewer_id: string;
          updated_at: string;
        };
        Insert: {
          workspace_id: string;
          default_reviewer_id: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["ticket_review_settings"]["Insert"]>;
      };
      learning_roadmaps: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          description: string | null;
          sort_order: number;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          description?: string | null;
          sort_order?: number;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["learning_roadmaps"]["Insert"]>;
      };
      resources: {
        Row: {
          id: string;
          workspace_id: string;
          title: string;
          description: string | null;
          url: string;
          category: string;
          tags: string[];
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          title: string;
          description?: string | null;
          url: string;
          category?: string;
          tags?: string[];
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["resources"]["Insert"]>;
      };
      resource_roadmap_mapping: {
        Row: {
          id: string;
          resource_id: string;
          roadmap_id: string;
          sort_order: number;
        };
        Insert: {
          id?: string;
          resource_id: string;
          roadmap_id: string;
          sort_order?: number;
        };
        Update: Partial<Database["public"]["Tables"]["resource_roadmap_mapping"]["Insert"]>;
      };
      qa_attempts: {
        Row: {
          id: string;
          workspace_id: string;
          roadmap_id: string;
          user_id: string;
          status: string;
          total_questions: number;
          turns: Json;
          score: number | null;
          summary: Json | null;
          ended_reason: string | null;
          started_at: string;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          roadmap_id: string;
          user_id: string;
          status?: string;
          total_questions?: number;
          turns?: Json;
          score?: number | null;
          summary?: Json | null;
          ended_reason?: string | null;
          started_at?: string;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["qa_attempts"]["Insert"]>;
      };
      meetings: {
        Row: {
          id: string;
          workspace_id: string;
          granola_note_id: string;
          title: string | null;
          event_title: string | null;
          summary_text: string | null;
          summary_markdown: string | null;
          attendees: Json;
          organiser_email: string | null;
          web_url: string | null;
          start_time: string | null;
          end_time: string | null;
          tickets_extracted_at: string | null;
          extracted_tickets_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          granola_note_id: string;
          title?: string | null;
          event_title?: string | null;
          summary_text?: string | null;
          summary_markdown?: string | null;
          attendees?: Json;
          organiser_email?: string | null;
          web_url?: string | null;
          start_time?: string | null;
          end_time?: string | null;
          tickets_extracted_at?: string | null;
          extracted_tickets_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["meetings"]["Insert"]>;
      };
      ticket_comments: {
        Row: {
          id: string;
          ticket_id: string;
          author_id: string;
          content: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          ticket_id: string;
          author_id: string;
          content: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["ticket_comments"]["Insert"]>;
      };
      content_ideas: {
        Row: {
          id: string;
          workspace_id: string;
          platform: ContentPlatform;
          platforms: ContentPlatform[];
          title: string;
          description: string | null;
          caption: string | null;
          status: ContentIdeaStatus;
          post_url: string | null;
          posted_at: string | null;
          status_changed_at: string | null;
          status_changed_by: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          scheduled_for: string | null;
          reference_links: string[];
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          platform: ContentPlatform;
          platforms?: ContentPlatform[];
          title: string;
          description?: string | null;
          caption?: string | null;
          status?: ContentIdeaStatus;
          post_url?: string | null;
          posted_at?: string | null;
          status_changed_at?: string | null;
          status_changed_by?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          scheduled_for?: string | null;
          reference_links?: string[];
          created_by: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["content_ideas"]["Insert"]>;
      };
      content_idea_attachments: {
        Row: {
          id: string;
          idea_id: string;
          workspace_id: string;
          kind: ContentAttachmentKind;
          storage_path: string | null;
          thumb_path: string | null;
          url: string | null;
          file_name: string | null;
          size_bytes: number | null;
          sort_order: number;
          // The app a file came through when it was not added on the board; null for the board itself.
          uploaded_via: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          idea_id: string;
          workspace_id: string;
          kind: ContentAttachmentKind;
          storage_path?: string | null;
          thumb_path?: string | null;
          url?: string | null;
          file_name?: string | null;
          size_bytes?: number | null;
          sort_order?: number;
          uploaded_via?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["content_idea_attachments"]["Insert"]>;
      };
      content_idea_review_points: {
        Row: {
          id: string;
          idea_id: string;
          workspace_id: string;
          body: string;
          is_resolved: boolean;
          resolved_at: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          idea_id: string;
          workspace_id: string;
          body: string;
          is_resolved?: boolean;
          resolved_at?: string | null;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["content_idea_review_points"]["Insert"]>;
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_workspace_member: {
        Args: { target_workspace_id: string; target_user_id: string };
        Returns: boolean;
      };
      is_workspace_admin: {
        Args: { target_workspace_id: string; target_user_id: string };
        Returns: boolean;
      };
      is_project_member: {
        Args: { target_project_id: string; target_user_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      workspace_role: WorkspaceRole;
      project_status: ProjectStatus;
      review_cadence: ReviewCadence;
      review_round_status: ReviewRoundStatus;
      review_assignment_status: ReviewAssignmentStatus;
      notification_type: NotificationType;
      ticket_status: TicketStatus;
      ticket_review_status: TicketReviewStatus;
      linear_link_source: LinearLinkSource;
      content_platform: ContentPlatform;
      content_idea_status: ContentIdeaStatus;
      content_attachment_kind: ContentAttachmentKind;
    };
  };
};
