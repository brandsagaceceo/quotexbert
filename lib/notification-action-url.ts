type NotificationLink = {
  type: string;
  payload?: Record<string, any> | null;
  relatedId?: string | null;
  relatedType?: string | null;
};

export function getNotificationActionUrl(notification: NotificationLink) {
  const payload = notification.payload || {};
  const normalizedType = notification.type.toLowerCase();

  if (
    normalizedType.startsWith("job_appointment_") &&
    notification.relatedType === "job" &&
    notification.relatedId
  ) {
    const jobId = encodeURIComponent(notification.relatedId);
    return payload.recipientRole === "contractor"
      ? `/profile?tab=accepted-jobs&appointmentJobId=${jobId}`
      : `/homeowner/jobs/${jobId}`;
  }

  if (notification.type === "LEAD_MATCHED") {
    const highlightId = payload.leadId || payload.jobId ||
      (notification.relatedType === "job" ? notification.relatedId : null);
    return highlightId
      ? `/contractor/jobs?highlight=${encodeURIComponent(highlightId)}`
      : "/contractor/jobs";
  }

  if (normalizedType === "quote_received" && notification.relatedId) {
    return `/homeowner/quotes?quoteId=${encodeURIComponent(notification.relatedId)}`;
  }

  if (
    ["quote_accepted", "quote_rejected", "quote_revision_requested", "quote_follow_up_due"].includes(normalizedType) &&
    notification.relatedId
  ) {
    return `/contractor/quotes?quoteId=${encodeURIComponent(notification.relatedId)}`;
  }

  if (["customer_follow_up_due", "customer_inquiry_received"].includes(normalizedType)) {
    return "/contractor/customers";
  }
  if (normalizedType === "customer_appointment_confirmed") {
    return "/contractor/appointments";
  }

  const contractorId = payload.contractorId || payload.fromUserId;
  const contractorSuffix = contractorId
    ? `&contractorId=${encodeURIComponent(contractorId)}`
    : "";

  if (payload.threadId) {
    return `/messages?threadId=${encodeURIComponent(payload.threadId)}${contractorSuffix}`;
  }
  if (payload.conversationId) {
    return `/messages?conversationId=${encodeURIComponent(payload.conversationId)}${contractorSuffix}`;
  }
  if (payload.leadId) {
    return `/messages?leadId=${encodeURIComponent(payload.leadId)}${contractorSuffix}`;
  }

  if (
    ["job_marked_complete", "job_completion_confirmed"].includes(normalizedType) &&
    notification.relatedType === "job" &&
    notification.relatedId
  ) {
    return `/messages?leadId=${encodeURIComponent(notification.relatedId)}${contractorSuffix}`;
  }

  if (payload.jobId) return "/messages";

  if (notification.relatedType === "conversation" && notification.relatedId) {
    return `/messages?conversationId=${encodeURIComponent(notification.relatedId)}`;
  }

  if (notification.relatedType === "job" && notification.relatedId) {
    return "/messages";
  }

  return "/notifications";
}
