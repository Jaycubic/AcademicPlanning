// src/components/planning/grid/RowActionsMenu.jsx
import {
  Menu, MenuButton, MenuList, MenuItem, MenuDivider,
  IconButton, Icon, Tooltip,
} from '@chakra-ui/react'
import {
  EllipsisVerticalIcon, PencilSquareIcon, ArrowsPointingOutIcon,
  PlusCircleIcon, ArrowsPointingInIcon, LockClosedIcon, LockOpenIcon,
  TrashIcon, ClockIcon, ArrowTopRightOnSquareIcon,
} from '@heroicons/react/24/outline'

export function RowActionsMenu({
  row,
  canStructEdit = true,
  disabledReason = null,
  onEdit,
  onResplit,
  onAddSection,
  onMerge,
  onUnmerge,
  onToggleLock,
  onCancelSection,
  onHardDelete,
  onViewHistory,
  onOpenOffering,
  customActions = [],
}) {
  const isMerged = row.is_merged
  const isLocked = row.locked
  const isManual = row.source === 'MANUAL'
  const canHardDelete = isManual && (!row.enrolled || row.enrolled === 0)

  return (
    <Menu isLazy placement="bottom-end">
      <MenuButton
        as={IconButton}
        size="xs"
        variant="ghost"
        icon={<Icon as={EllipsisVerticalIcon} boxSize={4} />}
        aria-label="Row actions"
        onClick={(e) => e.stopPropagation()}
      />
      <MenuList zIndex={10} fontSize="xs" onClick={(e) => e.stopPropagation()}>
        {/* Custom actions (e.g. from Phase 8) */}
        {customActions.map((act) => (
          <MenuItem
            key={act.key}
            icon={act.icon ? <Icon as={act.icon} boxSize={3.5} /> : undefined}
            onClick={() => act.onClick?.(row)}
            isDisabled={act.isDisabled}
            color={act.tone === 'danger' ? 'red.600' : undefined}
          >
            {act.label}
          </MenuItem>
        ))}

        {customActions.length > 0 && <MenuDivider />}

        {/* Structural actions */}
        <MenuItem
          icon={<Icon as={PencilSquareIcon} boxSize={3.5} />}
          onClick={() => onEdit?.(row)}
          isDisabled={!canStructEdit}
        >
          Edit Capacity / ID…
        </MenuItem>

        <MenuItem
          icon={<Icon as={ArrowsPointingOutIcon} boxSize={3.5} />}
          onClick={() => onResplit?.(row)}
          isDisabled={!canStructEdit}
        >
          Re-split Offering…
        </MenuItem>

        <MenuItem
          icon={<Icon as={PlusCircleIcon} boxSize={3.5} />}
          onClick={() => onAddSection?.(row)}
          isDisabled={!canStructEdit}
        >
          Add Section to Offering…
        </MenuItem>

        <MenuItem
          icon={<Icon as={ArrowsPointingInIcon} boxSize={3.5} />}
          onClick={() => onMerge?.(row)}
          isDisabled={!canStructEdit}
        >
          Merge with Other Sections…
        </MenuItem>

        {isMerged && (
          <MenuItem
            icon={<Icon as={ArrowsPointingOutIcon} boxSize={3.5} />}
            onClick={() => onUnmerge?.(row)}
            isDisabled={!canStructEdit}
          >
            Unmerge Section…
          </MenuItem>
        )}

        <MenuDivider />

        <MenuItem
          icon={<Icon as={isLocked ? LockOpenIcon : LockClosedIcon} boxSize={3.5} />}
          onClick={() => onToggleLock?.(row)}
          isDisabled={!canStructEdit}
        >
          {isLocked ? 'Unlock Section' : 'Lock Section'}
        </MenuItem>

        <MenuItem
          icon={<Icon as={ClockIcon} boxSize={3.5} />}
          onClick={() => onViewHistory?.(row)}
        >
          View Audit History
        </MenuItem>

        {row.offering_id && (
          <MenuItem
            icon={<Icon as={ArrowTopRightOnSquareIcon} boxSize={3.5} />}
            onClick={() => onOpenOffering?.(row)}
          >
            Open Offering Details
          </MenuItem>
        )}

        <MenuDivider />

        <MenuItem
          icon={<Icon as={TrashIcon} boxSize={3.5} />}
          onClick={() => onCancelSection?.(row)}
          isDisabled={!canStructEdit || row.status === 'CANCELLED'}
          color="red.600"
        >
          Cancel Section…
        </MenuItem>

        {canHardDelete && (
          <MenuItem
            icon={<Icon as={TrashIcon} boxSize={3.5} />}
            onClick={() => onHardDelete?.(row)}
            isDisabled={!canStructEdit}
            color="red.600"
          >
            Hard Delete Section…
          </MenuItem>
        )}
      </MenuList>
    </Menu>
  )
}
