import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAuditLog } from "@/lib/services/audit-service";
import { createNotification } from "@/lib/services/notification-service";
import { isWorkspaceAdmin } from "@/lib/services/workspace-service";
import { canDiscard, canMoveIdea, openPointsText, type AfterChanges, deriveIdeaTitle, diffAssignees, groupIntoDrafts, latestActivity } from "@/lib/utils/content-board";
import { sendContentDiscardEmail, sendContentIdeaAssignedEmail } from "@/lib/services/email-service";
import { BASE_PATH, getAppLink } from "@/lib/utils/app-url";
import { COUNTED_STATUSES, slotsUsed, type SlottedPlatform } from "@/lib/utils/posting-slots";
import { autoSchedule, checkPostingDay, notifyOverLimit, ScheduleNeedsInput } from "@/lib/services/posting-slots-service";
import type { ContentIdeaStatus, ContentPlatform } from "@/lib/db/types";
import { removeStoredFilesForIdea } from "@/lib/services/content-attachment-service";
import {
  assigneeIdsSchema,
  createContentIdeaSchema,
  updateContentIdeaSchema,
  type CreateContentIdeaInput,
  type UpdateContentIdeaInput,
} from "@/lib/validation/content-idea-schema";

export const CONTENT_IDEA_SELECT =
  "*, creator:profiles!content_ideas_created_by_fkey(id, full_name, email), reviewer:profiles!content_ideas_reviewed_by_fkey(full_name, email), mover:profiles!content_ideas_status_changed_by_fkey(full_name, email), attachments:content_idea_attachments(id, kind, thumb_path, sort_order, created_by, created_at, uploader:profiles!content_idea_attachments_created_by_fkey(full_name, email)), review_points:content_idea_review_points(id, is_resolved, created_at, resolved_at, author:profiles!content_idea_review_points_created_by_fkey(full_name, email)), markup_reviews:content_idea_reviews(created_at, author:profiles!content_idea_reviews_created_by_fkey(full_name, email)), changes_doer:profiles!content_ideas_changes_done_by_fkey(full_name, email), discarder:profiles!content_ideas_discarded_by_fkey(full_name, email), assignees:content_idea_assignees(user_id, profile:profiles!content_idea_assignees_user_id_fkey(id, full_name, email))";

export async function createContentIdea(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  createdBy: string,
  rawInput: CreateContentIdeaInput,
) {
  const input = createContentIdeaSchema.parse(rawInput);
  // Any one of the text fields is enough; the card's title is taken from whichever was filled in.
  const title = deriveIdeaTitle({
    title: input.title,
    description: input.description,
    caption: input.caption,
    referenceLinks: input.referenceLinks,
  });
  if (!title) throw new Error("Add a title, details, a caption or a reference post.");

  // Check the assignment is allowed before anything is saved, so a refused assignment can't leave
  // behind an idea the person never meant to create without it.
  const assigneeIds = input.assigneeIds ?? [];
  if (assigneeIds.length) await assertCanAssign(supabase, workspaceId, createdBy, assigneeIds);

  const { data: idea, error } = await supabase
    .from("content_ideas")
    .insert({
      workspace_id: workspaceId,
      title,
      description: input.description ?? null,
      caption: input.caption?.trim() || null,
      platform: input.platforms[0],
      platforms: input.platforms,
      ...(input.scheduledFor ? { scheduled_for: input.scheduledFor } : {}),
      ...(input.referenceLinks?.length ? { reference_links: input.referenceLinks } : {}),
      created_by: createdBy,
    })
    .select(CONTENT_IDEA_SELECT)
    .single();
  if (error) throw error;

  await writeAuditLog(supabase, {
    workspaceId,
    actorId: createdBy,
    action: "content_idea.created",
    entityType: "content_idea",
    entityId: idea.id,
  });

  if (assigneeIds.length) {
    await setIdeaAssignees(supabase, workspaceId, idea.id, createdBy, assigneeIds, { ideaTitle: title });
  }

  return idea;
}

// Only admins may assign, and only people who are active members of the workspace.
async function assertCanAssign(supabase: SupabaseClient<any>, workspaceId: string, actorId: string, userIds: string[]) {
  if (!(await isWorkspaceAdmin(workspaceId, actorId, supabase))) {
    throw new Error("Only admins can assign ideas.");
  }
  if (userIds.length === 0) return;
  const { data, error } = await supabase
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", workspaceId)
    .eq("status", "active")
    .in("user_id", userIds);
  if (error) throw error;
  const members = new Set((data ?? []).map((row: { user_id: string }) => row.user_id));
  if (userIds.some((id) => !members.has(id))) {
    throw new Error("You can only assign people who are in this workspace.");
  }
}

// Makes the idea's assignees exactly `rawIds`. Anyone newly added gets a notification in the bell
// (not the admin assigning themselves); anyone left out is simply taken off.
export async function setIdeaAssignees(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  rawIds: string[],
  options: { ideaTitle?: string } = {},
) {
  const ids = assigneeIdsSchema.parse(rawIds);
  await assertCanAssign(supabase, workspaceId, actorId, ids);

  const { data: existing, error: existingError } = await supabase
    .from("content_idea_assignees")
    .select("user_id")
    .eq("idea_id", ideaId);
  if (existingError) throw existingError;

  const { add, remove } = diffAssignees(
    (existing ?? []).map((row: { user_id: string }) => row.user_id),
    ids,
  );
  if (add.length === 0 && remove.length === 0) return { added: [] as string[], removed: [] as string[] };

  if (add.length) {
    const { error } = await supabase.from("content_idea_assignees").insert(
      add.map((userId) => ({ idea_id: ideaId, user_id: userId, workspace_id: workspaceId, assigned_by: actorId })),
    );
    if (error) throw error;
  }
  if (remove.length) {
    const { error } = await supabase.from("content_idea_assignees").delete().eq("idea_id", ideaId).in("user_id", remove);
    if (error) throw error;
  }

  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.assigned",
    entityType: "content_idea",
    entityId: ideaId,
    metadata: { added: add, removed: remove },
  });

  // Telling people is best effort: a failed notification or email must not undo the assignment.
  const toNotify = add.filter((userId) => userId !== actorId);
  if (toNotify.length) {
    let title = options.ideaTitle;
    if (!title) {
      const { data } = await supabase.from("content_ideas").select("title").eq("id", ideaId).maybeSingle();
      title = data?.title ?? "an idea";
    }
    const { data: people } = await supabase.from("profiles").select("id, full_name, email").in("id", [actorId, ...toNotify]);
    const nameOf = (id: string) => {
      const person = people?.find((candidate: { id: string }) => candidate.id === id);
      return person?.full_name || person?.email || "Someone";
    };
    const assignerName = nameOf(actorId);
    const ideaUrl = getAppLink(`/tools/content-board?idea=${ideaId}`);
    await Promise.allSettled(
      toNotify.flatMap((userId) => {
        const email = people?.find((candidate: { id: string; email: string | null }) => candidate.id === userId)?.email;
        return [
          createNotification({
            userId,
            type: "content_idea_assigned",
            title: "You were assigned a content idea",
            message: `${assignerName} assigned you “${title}” on the Content Board.`,
          }),
          email
            ? sendContentIdeaAssignedEmail(supabase, {
                to: email,
                assigneeName: nameOf(userId),
                assignerName,
                ideaTitle: title ?? "an idea",
                url: ideaUrl,
                workspaceId,
              })
            : Promise.resolve(),
        ];
      }),
    );
  }

  return { added: add, removed: remove };
}

export async function listContentIdeas(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  filters?: { status?: ContentIdeaStatus; platform?: ContentPlatform; createdBy?: string; postedSince?: string },
) {
  let query = supabase
    .from("content_ideas")
    .select(CONTENT_IDEA_SELECT)
    .eq("workspace_id", workspaceId);

  // The Board shows only recent posts in Posted; older ones stay in the database, on the calendar
  // and in every export.
  if (filters?.postedSince) {
    query = query.or(`status.neq.posted,posted_at.gte.${filters.postedSince},posted_at.is.null`);
  }

  if (filters?.status) {
    query = query.eq("status", filters.status);
  }
  if (filters?.platform) {
    query = query.or(`platform.eq.${filters.platform},platforms.cs.{${filters.platform}}`);
  }
  if (filters?.createdBy) {
    query = query.eq("created_by", filters.createdBy);
  }

  const { data, error } = await query.order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
}

// How long a post stays in the Board's Posted column after it went out.
export const POSTED_ON_BOARD_DAYS = 15;

export function postedCutoff(now = new Date()) {
  return new Date(now.getTime() - POSTED_ON_BOARD_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

// Posts that went out before the cutoff: just enough to list and find them.
export async function listOlderPosted(supabase: SupabaseClient<any>, workspaceId: string, before: string) {
  const { data, error } = await supabase
    .from("content_ideas")
    .select("id, title, platform, platforms, posted_at, scheduled_for, post_url")
    .eq("workspace_id", workspaceId)
    .eq("status", "posted")
    .lt("posted_at", before)
    .order("posted_at", { ascending: false })
    .limit(1000);
  if (error) throw error;
  return (data ?? []) as OlderPost[];
}

export type OlderPost = {
  id: string;
  title: string;
  platform: ContentPlatform | null;
  platforms: ContentPlatform[] | null;
  posted_at: string;
  scheduled_for: string | null;
  post_url: string | null;
};

type EmbeddedPerson = { full_name: string | null; email: string | null } | { full_name: string | null; email: string | null }[] | null;

// PostgREST may give an embedded person as one object or a list.
function personName(person: EmbeddedPerson | undefined) {
  const one = Array.isArray(person) ? person[0] : person;
  return one?.full_name || one?.email || null;
}

type IdeaWithEmbeds = {
  status?: ContentIdeaStatus;
  status_changed_at?: string | null;
  mover?: EmbeddedPerson;
  reviewed_at?: string | null;
  reviewer?: EmbeddedPerson;
  attachments?:
    | {
        id: string;
        kind: "image" | "pdf" | "link";
        thumb_path: string | null;
        sort_order: number;
        created_by?: string;
        created_at?: string;
        uploader?: EmbeddedPerson;
      }[]
    | null;
  review_points?:
    | { id: string; is_resolved: boolean; created_at?: string; resolved_at?: string | null; author?: EmbeddedPerson }[]
    | null;
  markup_reviews?: { created_at: string; author?: EmbeddedPerson }[] | null;
  changes_done_at?: string | null;
  changes_doer?: EmbeddedPerson;
};

export type CardThumbnail = { kind: "image" | "pdf" | "link"; url: string | null };

// Adds the small things a board card shows: attachment count, review counts, when the first
// feedback came in, and a thumbnail. The thumbnail comes from the latest draft: its first upload that
// has a small preview image (a picture, or the first page of a PDF carousel). Without one, the
// earliest such upload; otherwise just the kind of file.
export async function attachCardPreviews<T extends IdeaWithEmbeds>(supabase: SupabaseClient<any>, ideas: T[]) {
  const firstThumb = new Map<number, { path: string; kind: "image" | "pdf" }>();
  ideas.forEach((idea, index) => {
    const sorted = [...(idea.attachments ?? [])].sort((a, b) => a.sort_order - b.sort_order);
    const drafts = groupIntoDrafts(sorted, (item) => item.created_by ?? "", (item) => item.created_at ?? "");
    const hasThumb = (item: (typeof sorted)[number]) => item.kind !== "link" && Boolean(item.thumb_path);
    const withThumb = drafts[drafts.length - 1]?.find(hasThumb) ?? sorted.find(hasThumb);
    if (withThumb?.thumb_path) firstThumb.set(index, { path: withThumb.thumb_path, kind: withThumb.kind as "image" | "pdf" });
  });
  // Served from the app at a fixed address (see /api/content-board/thumb) so browsers keep them.
  const thumbUrl = (path: string) => `${BASE_PATH}/api/content-board/thumb/${path.split("/").map(encodeURIComponent).join("/")}`;

  return ideas.map((idea, index) => {
    const attachments = idea.attachments ?? [];
    const points = idea.review_points ?? [];
    const thumb = firstThumb.get(index);
    const thumbnail: CardThumbnail | null = thumb
      ? { kind: thumb.kind, url: thumbUrl(thumb.path) }
      : attachments.some((item) => item.kind === "pdf")
        ? { kind: "pdf", url: null }
        : attachments.some((item) => item.kind === "image")
          ? { kind: "image", url: null }
          : attachments.length > 0
            ? { kind: "link", url: null }
            : null;
    const feedbackTimes = points.map((point) => point.created_at).filter((value): value is string => Boolean(value)).sort();
    return {
      ...idea,
      attachment_count: attachments.length,
      file_count: attachments.filter((item) => item.kind !== "link").length,
      review_count: points.length,
      open_review_count: points.filter((point) => !point.is_resolved).length,
      first_feedback_at: feedbackTimes[0] ?? null,
      latest_activity: latestActivity({
        movedAt: idea.status_changed_at ?? null,
        moverName: personName(idea.mover),
        movedTo: idea.status,
        reviewedAt: idea.reviewed_at ?? null,
        reviewerName: personName(idea.reviewer),
        points: points
          .filter((point) => point.created_at)
          .map((point) => ({ createdAt: point.created_at as string, resolvedAt: point.resolved_at ?? null, authorName: personName(point.author) })),
        uploads: attachments
          .filter((item) => item.created_at)
          .map((item) => ({ createdAt: item.created_at as string, uploaderName: personName(item.uploader) })),
        markups: (idea.markup_reviews ?? []).map((review) => ({ createdAt: review.created_at, authorName: personName(review.author) })),
        changesDoneAt: idea.changes_done_at ?? null,
        changesDoneByName: personName(idea.changes_doer),
      }),
      thumbnail,
    };
  });
}

// Moves an idea to another column, if this person is allowed to make that move (see canMoveIdea).
// A date can come along when shortlisting, so the idea lands on the calendar at the same time.
// Shortlisting puts an Instagram/LinkedIn idea without a day on the first day with room; other
// platforms need a day picked, and going over a day's slots needs a reason (see posting-slots).
export async function moveContentIdea(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  to: ContentIdeaStatus,
  options: { scheduledFor?: string | null; overLimitReason?: string | null } = {},
) {
  const [{ data: idea, error }, isAdmin] = await Promise.all([
    supabase
      .from("content_ideas")
      .select("id, title, status, scheduled_for, platforms, platform, after_changes, assignees:content_idea_assignees(user_id)")
      .eq("id", ideaId)
      .maybeSingle(),
    isWorkspaceAdmin(workspaceId, actorId, supabase),
  ]);
  if (error) throw error;
  if (!idea) throw new Error("This idea no longer exists.");
  // Already there (someone else moved it, or this screen was out of date): nothing to refuse. A
  // posting day chosen at the same time is still saved.
  if (idea.status === to) {
    if (options.scheduledFor) {
      return updateContentIdea(supabase, workspaceId, ideaId, actorId, { scheduledFor: options.scheduledFor }, { overLimitReason: options.overLimitReason });
    }
    return idea;
  }
  // A team member shortlists only once every review point is fixed.
  let openReviewCount = 0;
  if (!isAdmin && idea.status === "feedback" && to === "approved" && idea.after_changes !== "shortlist") {
    const { count, error: countError } = await supabase
      .from("content_idea_review_points")
      .select("id", { count: "exact", head: true })
      .eq("idea_id", ideaId)
      .eq("is_resolved", false);
    if (countError) throw countError;
    openReviewCount = count ?? 0;
  }
  const afterChanges = (idea.after_changes ?? null) as AfterChanges | null;
  if (!canMoveIdea({ from: idea.status, to, isAdmin, openReviewCount, afterChanges })) {
    throw new Error(
      isAdmin
        ? "That move isn't allowed from here."
        : idea.status === "feedback" && to === "approved" && afterChanges === "review"
          ? "An admin asked to review this again first. Use \u201cChanges done, send for review\u201d."
          : openReviewCount > 0
          ? `${openPointsText(openReviewCount)}. Mark ${openReviewCount === 1 ? "it" : "them"} as fixed, then shortlist.`
          : "Only admins can move an idea into or out of that column.",
    );
  }
  // Coming onto the calendar (into Shortlisted, In Progress or Posted from elsewhere).
  const entering = COUNTED_STATUSES.includes(to) && !COUNTED_STATUSES.includes(idea.status);
  const day: string | null = options.scheduledFor || idea.scheduled_for || null;
  let over: SlottedPlatform[] = [];
  if (entering && day) {
    over = await checkPostingDay(supabase, { workspaceId, ideaId, ideaTitle: idea.title, day, platforms: idea.platforms, platform: idea.platform, overLimitReason: options.overLimitReason });
  } else if (entering && to !== "posted" && slotsUsed(idea).length === 0) {
    throw new ScheduleNeedsInput({ kind: "day", ideaTitle: idea.title });
  }
  const moved = await updateContentIdea(
    supabase,
    workspaceId,
    ideaId,
    actorId,
    { status: to, ...(options.scheduledFor ? { scheduledFor: options.scheduledFor } : {}) },
    { slotsChecked: true },
  );
  // Best effort: the move is saved; without a day it just waits in the calendar's unscheduled list.
  if (entering && !day && to !== "posted") await autoSchedule(supabase, ideaId).catch((scheduleError) => console.error("auto-schedule failed", scheduleError));
  if (over.length && day) {
    await notifyOverLimit(supabase, { workspaceId, ideaId, ideaTitle: idea.title, actorId, day, platforms: over, reason: options.overLimitReason ?? "" });
  }
  // Taken out of Discarded (an admin dragging it, or the card menu): it's an active idea again.
  if (idea.status === "discarded") {
    await supabase
      .from("content_ideas")
      .update({ discarded_at: null, discarded_by: null, discard_reason: null, discarded_from: null })
      .eq("id", ideaId);
    await notifyCreatorOfDiscard(supabase, { workspaceId, ideaId, actorId, kind: "restored", restoredTo: to });
  }
  // Shortlisted and beyond, the review round is over: what the admin asked for after the changes no
  // longer applies (if the idea comes back to Feedback, the admin decides afresh).
  if (["approved", "in_progress", "posted"].includes(to) && (idea.after_changes || to === "approved")) {
    await supabase.from("content_ideas").update({ after_changes: null, changes_done_at: null, changes_done_by: null }).eq("id", ideaId);
  }
  // Starting work on an idea nobody is assigned to makes whoever started it the assignee, so the card
  // shows who is posting it. Best effort: the move itself has already been saved.
  if (to === "in_progress" && (idea.assignees ?? []).length === 0) {
    await assignSelf(supabase, workspaceId, ideaId, actorId).catch(() => undefined);
  }
  return moved;
}

// Adds the person themselves as an assignee (anyone in the workspace may do this; assigning other
// people stays with admins).
async function assignSelf(supabase: SupabaseClient<any>, workspaceId: string, ideaId: string, actorId: string) {
  const { error } = await supabase
    .from("content_idea_assignees")
    .insert({ idea_id: ideaId, user_id: actorId, workspace_id: workspaceId, assigned_by: actorId });
  if (error && !/duplicate|unique/i.test(error.message)) throw error;
  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.assigned",
    entityType: "content_idea",
    entityId: ideaId,
    metadata: { added: [actorId], removed: [], reason: "started work" },
  });
}

// `overLimitReason` is needed when the change puts a 3rd Instagram or LinkedIn post on a day.
export async function updateContentIdea(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  rawInput: UpdateContentIdeaInput,
  options: { overLimitReason?: string | null; slotsChecked?: boolean } = {},
) {
  const input = updateContentIdeaSchema.parse(rawInput);

  // A new day or new platforms on an idea that's on the calendar: is there room?
  let over: SlottedPlatform[] = [];
  let slotDay: string | null = null;
  let slotTitle = "";
  if (!options.slotsChecked && (input.scheduledFor !== undefined || input.platforms !== undefined)) {
    const { data: current, error: currentError } = await supabase
      .from("content_ideas")
      .select("title, status, scheduled_for, platforms, platform")
      .eq("id", ideaId)
      .maybeSingle();
    if (currentError) throw currentError;
    if (current) {
      const day = input.scheduledFor !== undefined ? input.scheduledFor : current.scheduled_for;
      const platforms = input.platforms ?? current.platforms;
      const status = input.status ?? current.status;
      const changed = day !== current.scheduled_for || String(platforms ?? []) !== String(current.platforms ?? []);
      if (day && changed && COUNTED_STATUSES.includes(status)) {
        slotDay = day;
        slotTitle = input.title ?? current.title;
        over = await checkPostingDay(supabase, {
          workspaceId,
          ideaId,
          ideaTitle: slotTitle,
          day,
          platforms,
          platform: platforms?.[0] ?? current.platform,
          overLimitReason: options.overLimitReason,
        });
      }
    }
  }

  const update: Record<string, unknown> = {};
  if (input.title !== undefined) update.title = input.title;
  if (input.description !== undefined) update.description = input.description;
  if (input.caption !== undefined) update.caption = input.caption?.trim() || null;
  if (input.platforms !== undefined) {
    update.platforms = input.platforms;
    update.platform = input.platforms[0];
  }
  if (input.status !== undefined) update.status = input.status;
  if (input.scheduledFor !== undefined) update.scheduled_for = input.scheduledFor;
  if (input.referenceLinks !== undefined) update.reference_links = input.referenceLinks;
  if (input.postUrl !== undefined) update.post_url = input.postUrl;

  const { data: idea, error } = await supabase
    .from("content_ideas")
    .update(update)
    .eq("id", ideaId)
    .select(CONTENT_IDEA_SELECT)
    .single();
  if (error) throw error;

  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.updated",
    entityType: "content_idea",
    entityId: ideaId,
    metadata: options.overLimitReason && over.length ? { ...update, over_limit_reason: options.overLimitReason } : update,
  });
  if (over.length && slotDay) {
    await notifyOverLimit(supabase, { workspaceId, ideaId, ideaTitle: slotTitle, actorId, day: slotDay, platforms: over, reason: options.overLimitReason ?? "" });
  }

  return idea;
}

export async function setIdeaReviewed(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  reviewed: boolean,
) {
  const { data, error } = await supabase
    .from("content_ideas")
    .update(reviewed ? { reviewed_at: new Date().toISOString(), reviewed_by: actorId } : { reviewed_at: null, reviewed_by: null })
    .eq("id", ideaId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Could not update this idea.");

  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: reviewed ? "content_idea.reviewed" : "content_idea.review_cleared",
    entityType: "content_idea",
    entityId: ideaId,
  });
}

export async function deleteContentIdea(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
) {
  await removeStoredFilesForIdea(supabase, ideaId);
  const { error } = await supabase.from("content_ideas").delete().eq("id", ideaId);
  if (error) throw error;

  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.deleted",
    entityType: "content_idea",
    entityId: ideaId,
  });
}

// What happens once the team has made the changes an admin asked for (admins only): the team moves it
// on to Shortlisted themselves, or it comes back for another review. Null clears the choice. Choosing
// again starts a new round, so an earlier "changes done" is cleared.
export async function setAfterChanges(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  value: AfterChanges | null,
) {
  if (!(await isWorkspaceAdmin(workspaceId, actorId, supabase))) throw new Error("Only admins can choose this.");
  const { data, error } = await supabase
    .from("content_ideas")
    .update({ after_changes: value, changes_done_at: null, changes_done_by: null })
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("This idea no longer exists.");
}

// A team member has made the changes an admin asked to review again: noted on the idea, and the
// admins get a bell notification.
export async function markChangesDone(supabase: SupabaseClient<any>, workspaceId: string, ideaId: string, actorId: string) {
  const { data: idea, error } = await supabase
    .from("content_ideas")
    .select("id, title, status, after_changes")
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!idea) throw new Error("This idea no longer exists.");
  if (idea.status !== "feedback" || idea.after_changes !== "review") {
    throw new Error("This idea isn't waiting for changes to review any more. Refresh the board.");
  }
  const { error: updateError } = await supabase
    .from("content_ideas")
    .update({ changes_done_at: new Date().toISOString(), changes_done_by: actorId })
    .eq("id", ideaId);
  if (updateError) throw updateError;

  const [{ data: admins }, { data: actor }] = await Promise.all([
    supabase.from("workspace_members").select("user_id").eq("workspace_id", workspaceId).eq("role", "admin").eq("status", "active"),
    supabase.from("profiles").select("full_name, email").eq("id", actorId).maybeSingle(),
  ]);
  const name = actor?.full_name || actor?.email || "Someone";
  // Telling admins is best effort: the change is saved either way.
  await Promise.allSettled(
    (admins ?? [])
      .map((row: { user_id: string }) => row.user_id)
      .filter((userId: string) => userId !== actorId)
      .map((userId: string) =>
        createNotification({
          userId,
          type: "content_idea_changes_done",
          title: "Changes ready for review",
          message: `${name} made the changes on \u201c${idea.title}\u201d. It's ready for your review.`,
        }),
      ),
  );
}

// New feedback after the team said the changes were done starts the next review round.
export async function startNewReviewRound(supabase: SupabaseClient<any>, ideaId: string) {
  await supabase
    .from("content_ideas")
    .update({ changes_done_at: null, changes_done_by: null })
    .eq("id", ideaId)
    .not("changes_done_at", "is", null);
}

// Anyone on the team can discard an idea in Ideas or Feedback, with an optional reason. It moves to the
// Discarded column, remembering where it was so Restore can put it back.
export async function discardIdea(
  supabase: SupabaseClient<any>,
  workspaceId: string,
  ideaId: string,
  actorId: string,
  reason: string | null,
) {
  const { data: idea, error } = await supabase
    .from("content_ideas")
    .select("id, status")
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!idea) throw new Error("This idea no longer exists.");
  if (idea.status === "discarded") return;
  if (!canDiscard(idea.status)) throw new Error("Only ideas in Ideas or Feedback can be discarded.");
  const trimmed = reason?.trim().slice(0, 500) || null;
  // Only while it's still where it was read from, so two people acting at once can't clash.
  const { data: updated, error: updateError } = await supabase
    .from("content_ideas")
    .update({
      status: "discarded",
      discarded_at: new Date().toISOString(),
      discarded_by: actorId,
      discard_reason: trimmed,
      discarded_from: idea.status,
    })
    .eq("id", ideaId)
    .eq("status", idea.status)
    .select("id");
  if (updateError) throw updateError;
  if (!updated?.length) throw new Error("Someone moved this idea just now. Refresh the board and try again.");
  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.discarded",
    entityType: "content_idea",
    entityId: ideaId,
    metadata: { from: idea.status, reason: trimmed },
  });
  await notifyCreatorOfDiscard(supabase, { workspaceId, ideaId, actorId, kind: "discarded", reason: trimmed });
}

// Puts a discarded idea back in the column it was discarded from (Ideas if that isn't known).
export async function restoreIdea(supabase: SupabaseClient<any>, workspaceId: string, ideaId: string, actorId: string) {
  const { data: idea, error } = await supabase
    .from("content_ideas")
    .select("id, status, discarded_from")
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!idea) throw new Error("This idea no longer exists.");
  if (idea.status !== "discarded") return;
  const to: ContentIdeaStatus = idea.discarded_from === "feedback" ? "feedback" : "idea";
  const { error: updateError } = await supabase
    .from("content_ideas")
    .update({ status: to, discarded_at: null, discarded_by: null, discard_reason: null, discarded_from: null })
    .eq("id", ideaId)
    .eq("status", "discarded");
  if (updateError) throw updateError;
  await writeAuditLog(supabase, {
    workspaceId,
    actorId,
    action: "content_idea.restored",
    entityType: "content_idea",
    entityId: ideaId,
    metadata: { to },
  });
  await notifyCreatorOfDiscard(supabase, { workspaceId, ideaId, actorId, kind: "restored", restoredTo: to });
}

const COLUMN_NAMES: Partial<Record<ContentIdeaStatus, string>> = {
  idea: "Ideas",
  feedback: "Feedback",
  approved: "Shortlisted",
  in_progress: "In Progress",
  posted: "Posted",
};

// Tells whoever added the idea (by email and in the bell) that someone else discarded or restored it.
// Best effort: the discard or restore is already saved, so a failed email never undoes it.
export async function notifyCreatorOfDiscard(
  supabase: SupabaseClient<any>,
  input: { workspaceId: string; ideaId: string; actorId: string; kind: "discarded" | "restored"; reason?: string | null; restoredTo?: ContentIdeaStatus },
) {
  try {
    const { data: idea } = await supabase.from("content_ideas").select("title, created_by").eq("id", input.ideaId).maybeSingle();
    if (!idea?.created_by || idea.created_by === input.actorId) return;
    const { data: people } = await supabase.from("profiles").select("id, full_name, email").in("id", [input.actorId, idea.created_by]);
    const person = (id: string) => people?.find((candidate: { id: string }) => candidate.id === id);
    const actorName = person(input.actorId)?.full_name || person(input.actorId)?.email || "Someone";
    const creator = person(idea.created_by);
    const title = idea.title || "your idea";
    const column = COLUMN_NAMES[input.restoredTo ?? "idea"] ?? "Ideas";
    const reason = input.kind === "discarded" ? input.reason?.trim() || null : null;
    await Promise.allSettled([
      createNotification({
        userId: idea.created_by,
        type: input.kind === "discarded" ? "content_idea_discarded" : "content_idea_restored",
        title: input.kind === "discarded" ? "Your idea was discarded" : "Your idea was restored",
        message:
          input.kind === "discarded"
            ? `${actorName} discarded \u201c${title}\u201d.${reason ? ` Reason: ${reason}` : ""}`
            : `${actorName} restored \u201c${title}\u201d to ${column}.`,
      }),
      creator?.email
        ? sendContentDiscardEmail(supabase, {
            to: creator.email,
            recipientName: creator.full_name || creator.email,
            actorName,
            ideaTitle: title,
            kind: input.kind,
            reason,
            restoredTo: column,
            url: getAppLink(`/tools/content-board?idea=${input.ideaId}`),
            workspaceId: input.workspaceId,
          })
        : Promise.resolve(),
    ]);
  } catch (error) {
    console.error("discard notification failed", error);
  }
}

// Admins only: removes a discarded idea and its files for good.
export async function deleteDiscardedIdea(supabase: SupabaseClient<any>, workspaceId: string, ideaId: string, actorId: string) {
  if (!(await isWorkspaceAdmin(workspaceId, actorId, supabase))) throw new Error("Only admins can delete ideas for good.");
  const { data: idea, error } = await supabase
    .from("content_ideas")
    .select("id, status")
    .eq("id", ideaId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  if (!idea) return;
  if (idea.status !== "discarded") throw new Error("Discard the idea first; only discarded ideas are deleted from here.");
  await deleteContentIdea(supabase, workspaceId, ideaId, actorId);
}
