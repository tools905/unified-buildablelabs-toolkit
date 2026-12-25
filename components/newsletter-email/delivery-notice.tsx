import { FlaskConical, TriangleAlert } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { deliverySetupProblem } from "@/lib/services/newsletter-gmail-mailer";
import { isSimulatedDelivery } from "@/lib/utils/newsletter-delivery-mode";

// Always visible while email isn't really going out, so nobody mistakes a practice run for a send.
export function DeliveryNotice() {
  const simulated = isSimulatedDelivery();
  const problem = deliverySetupProblem();
  if (!simulated && !problem) return null;
  const Icon = simulated ? FlaskConical : TriangleAlert;
  return (
    <Alert className="mb-6 flex items-start gap-3" role="status">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
      <p>{simulated ? "Practice mode: nothing you send here is delivered to anyone." : problem}</p>
    </Alert>
  );
}
