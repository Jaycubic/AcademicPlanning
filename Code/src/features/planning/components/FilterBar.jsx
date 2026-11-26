// src/components/planning/FilterBar.jsx
import {
  Box, Flex, Input, InputGroup, InputLeftElement, Button, Badge,
  HStack, Tag, TagLabel, TagCloseButton, Icon, Text,
} from '@chakra-ui/react'
import { MagnifyingGlassIcon, FunnelIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { useDebounced } from '../../../hooks/planning/useDebounced'
import { useState, useEffect } from 'react'

/**
 * Search + Filters button + active chip row (same pattern as AnnexureStudent Zone 3).
 * Props: {
 *   search, onSearch,
 *   filterCount, onFiltersOpen,
 *   onClearAll,
 *   quickFilters: [{ key, label, active, onClick }],
 *   rightSlot,   // extra elements on the right
 * }
 */
export function FilterBar({
  search: externalSearch = '',
  onSearch,
  filterCount = 0,
  onFiltersOpen,
  onClearAll,
  quickFilters = [],
  rightSlot,
}) {
  const [local, setLocal] = useState(externalSearch)
  const debounced = useDebounced(local, 400)

  useEffect(() => {
    onSearch?.(debounced)
  }, [debounced]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Flex direction="column" gap={2}>
      <Flex gap={2} align="center" flexWrap="wrap">
        <InputGroup size="sm" maxW="300px">
          <InputLeftElement pointerEvents="none">
            <Icon as={MagnifyingGlassIcon} boxSize={4} color="gray.400" />
          </InputLeftElement>
          <Input
            placeholder="Search…"
            value={local}
            onChange={(e) => setLocal(e.target.value)}
            borderRadius="8px"
            bg="white"
            border="1px solid #E2E8F0"
            _focus={{ borderColor: 'blue.400', boxShadow: '0 0 0 1px #3B82F6' }}
          />
        </InputGroup>

        {onFiltersOpen && (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<Icon as={FunnelIcon} boxSize={4} />}
            onClick={onFiltersOpen}
            borderRadius="8px"
            position="relative"
          >
            Filters
            {filterCount > 0 && (
              <Badge
                colorScheme="blue"
                borderRadius="full"
                fontSize="10px"
                px={1.5}
                ml={1}
              >
                {filterCount}
              </Badge>
            )}
          </Button>
        )}

        {filterCount > 0 && onClearAll && (
          <Button
            size="xs"
            variant="ghost"
            colorScheme="gray"
            leftIcon={<Icon as={XMarkIcon} boxSize={3} />}
            onClick={onClearAll}
          >
            Clear all
          </Button>
        )}

        {rightSlot && <Box ml="auto">{rightSlot}</Box>}
      </Flex>

      {/* Quick-filter chips */}
      {quickFilters.length > 0 && (
        <HStack spacing={2} flexWrap="wrap">
          {quickFilters.map((qf) => (
            <Tag
              key={qf.key}
              size="sm"
              borderRadius="full"
              variant={qf.active ? 'solid' : 'subtle'}
              colorScheme={qf.active ? 'blue' : 'gray'}
              cursor="pointer"
              onClick={qf.onClick}
              _hover={{ opacity: 0.8 }}
              transition="all 0.15s"
            >
              <TagLabel fontSize="xs">{qf.label}</TagLabel>
            </Tag>
          ))}
        </HStack>
      )}
    </Flex>
  )
}
