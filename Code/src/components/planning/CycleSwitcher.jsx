// src/components/planning/CycleSwitcher.jsx
import {
  Menu, MenuButton, MenuList, MenuItem, Button, HStack, Text, Skeleton,
} from '@chakra-ui/react'
import { ChevronDownIcon } from '@heroicons/react/24/outline'
import { StatusChip } from './StatusChip'

/**
 * Cycle selector dropdown.
 * Props: { cycles, selectedId, onSelect(id), isLoading }
 */
export function CycleSwitcher({ cycles, selectedId, onSelect, isLoading }) {
  const safeCycles = Array.isArray(cycles) ? cycles : []
  const selected = safeCycles.find((c) => c.id === selectedId)

  if (isLoading) return <Skeleton height="32px" width="160px" borderRadius="8px" />

  return (
    <Menu placement="bottom-start">
      <MenuButton
        as={Button}
        size="sm"
        variant="outline"
        borderRadius="8px"
        rightIcon={<ChevronDownIcon className="h-4 w-4" />}
        minW="160px"
        textAlign="left"
      >
        <HStack spacing={2}>
          <Text fontSize="sm" fontWeight="600" noOfLines={1}>
            {selected ? selected.academic_year : 'Select cycle'}
          </Text>
          {selected && <StatusChip status={selected.status} />}
        </HStack>
      </MenuButton>
      <MenuList borderRadius="12px" boxShadow="xl" border="1px solid #E2E8F0" minW="220px">
        {safeCycles.length === 0 && (
          <MenuItem isDisabled fontSize="sm" color="gray.400">
            No cycles found
          </MenuItem>
        )}
        {safeCycles.map((c) => (
          <MenuItem
            key={c.id}
            onClick={() => onSelect(c.id)}
            bg={c.id === selectedId ? '#EFF6FF' : undefined}
            borderRadius="8px"
            mx={1}
            w="calc(100% - 8px)"
          >
            <HStack spacing={2} w="full" justify="space-between">
              <Text fontSize="sm" fontWeight={c.id === selectedId ? '700' : '500'}>
                {c.academic_year}
              </Text>
              <HStack spacing={1}>
                {c.is_baseline && (
                  <StatusChip status="baseline" />
                )}
                <StatusChip status={c.status} />
              </HStack>
            </HStack>
          </MenuItem>
        ))}
      </MenuList>
    </Menu>
  )
}
