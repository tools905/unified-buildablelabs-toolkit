import { redirect } from "next/navigation";

// The application form used to live at an address ending in a key (/apply/FDdx…). Links already
// shared keep working: they go to the plain address, which says so itself when applications are off.
export default function OldApplyLink() {
  redirect("/apply");
}
