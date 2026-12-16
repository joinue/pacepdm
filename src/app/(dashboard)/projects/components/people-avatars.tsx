import { AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar";
import { UserAvatar } from "@/components/ui/user-avatar";
import { avatarRow, nameIn, type BoardPerson } from "../board-model";

/**
 * A card's team as a row of faces: the lead first, then contributors, then
 * "+N" for whoever does not fit. Someone with no profile picture shows as
 * their initials.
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
    // Side by side, not overlapped: at this size the usual overlap covers the
    // second letter of every set of initials but the last.
    <AvatarGroup className="space-x-0.5">
      {shown.map((id) => {
        const name = nameIn(people, id);
        return (
          <UserAvatar
            key={id}
            userId={id}
            name={name}
            size="sm"
            title={id === leadId ? `${name} (lead)` : name}
          />
        );
      })}
      {extra > 0 && <AvatarGroupCount>+{extra}</AvatarGroupCount>}
    </AvatarGroup>
  );
}
