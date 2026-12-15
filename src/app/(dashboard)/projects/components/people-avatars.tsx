import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { avatarRow, initials, nameIn, type BoardPerson } from "../board-model";

/**
 * A card's team as a row of initials: the lead first, then contributors, then
 * "+N" for whoever does not fit. Initials only, because a person has no
 * picture stored.
 */
export function PeopleAvatars({
  leadId,
  memberIds,
  people,
  max = 4,
}: {
  leadId: string | null;
  memberIds: readonly string[];
  people: readonly BoardPerson[];
  max?: number;
}) {
  const { shown, extra } = avatarRow(leadId, memberIds, max);
  if (shown.length === 0) {
    return <span className="text-xs text-muted-foreground">No lead</span>;
  }
  return (
    <AvatarGroup>
      {shown.map((id) => {
        const name = nameIn(people, id);
        return (
          <Avatar key={id} size="sm" title={id === leadId ? `${name} (lead)` : name}>
            <AvatarFallback>{initials(name)}</AvatarFallback>
          </Avatar>
        );
      })}
      {extra > 0 && <AvatarGroupCount>+{extra}</AvatarGroupCount>}
    </AvatarGroup>
  );
}
