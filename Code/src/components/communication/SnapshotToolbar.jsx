// components/communication/SnapshotToolbar.jsx
// Enterprise command-bar style snapshot selector.
// Replaces the old card-based snapshot selector.
import React from 'react';
import {
  Box, Flex, HStack, Text, Select, Button, IconButton, Tag, TagLabel,
  TagCloseButton, Wrap, WrapItem, Tooltip, Icon, Badge,
} from '@chakra-ui/react';
import {
  PlusIcon, ArrowPathIcon, ViewColumnsIcon, ClipboardDocumentListIcon,
} from '@heroicons/react/24/outline';

export default function SnapshotToolbar({
  allSnapshots,
  selectedSnapshots,
  pickValue,
  onPickChange,
  onAdd,
  onRemove,
  onLoad,
  compareMode,
  onToggleCompare,
  isLoading,
}) {
  return (
    <Box
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="8px"
      px={4}
      py="10px"
      mb={3}
    >
      <Flex align="center" gap={3} flexWrap="wrap">
        {/* Icon label */}
        <HStack spacing={1} flexShrink={0}>
          <Icon as={ClipboardDocumentListIcon} boxSize={4} color="#64748B" />
          <Text fontSize="11px" fontWeight={700} color="#64748B" textTransform="uppercase" letterSpacing="0.05em">
            Workspace
          </Text>
        </HStack>

        {/* Separator */}
        <Box w="1px" h="20px" bg="#E2E8F0" flexShrink={0} />

        {/* Snapshot selector */}
        <Box flex="1" minW="220px" maxW="380px">
          <Select
            size="sm"
            borderRadius="6px"
            fontSize="13px"
            value={pickValue}
            onChange={e => onPickChange(e.target.value)}
            placeholder="— select snapshot —"
            bg="white"
            border="1px solid #CBD5E1"
            _hover={{ borderColor: '#94A3B8' }}
          >
            {allSnapshots.map(s => (
              <option key={s.id} value={s.id}>
                [{s.batch}] {s.name} — {s.academic_year}
              </option>
            ))}
          </Select>
        </Box>

        {/* Add */}
        <Tooltip label="Add snapshot to workspace" hasArrow>
          <Button
            size="sm"
            leftIcon={<Icon as={PlusIcon} boxSize={4} />}
            onClick={onAdd}
            variant="outline"
            borderRadius="6px"
            borderColor="#CBD5E1"
            color="#374151"
            fontSize="13px"
            _hover={{ bg: '#F1F5F9' }}
            flexShrink={0}
          >
            Add
          </Button>
        </Tooltip>

        {/* Compare toggle */}
        <Tooltip label={compareMode ? 'Exit compare mode' : 'Compare 2 snapshots side-by-side'} hasArrow>
          <Button
            size="sm"
            leftIcon={<Icon as={ViewColumnsIcon} boxSize={4} />}
            onClick={onToggleCompare}
            variant={compareMode ? 'solid' : 'outline'}
            colorScheme={compareMode ? 'purple' : 'gray'}
            borderRadius="6px"
            fontSize="13px"
            flexShrink={0}
          >
            Compare
            {compareMode && (
              <Badge ml={1} colorScheme="purple" variant="subtle" fontSize="9px">ON</Badge>
            )}
          </Button>
        </Tooltip>

        {/* Load */}
        <Button
          size="sm"
          leftIcon={<Icon as={ArrowPathIcon} boxSize={4} />}
          onClick={onLoad}
          colorScheme="blue"
          borderRadius="6px"
          fontSize="13px"
          isLoading={isLoading}
          loadingText="Loading…"
          isDisabled={selectedSnapshots.length === 0}
          flexShrink={0}
        >
          Load Workspace
        </Button>

        {/* Selected chips */}
        {selectedSnapshots.length > 0 && (
          <>
            <Box w="1px" h="20px" bg="#E2E8F0" flexShrink={0} />
            <Wrap spacing={1} flex={1} minW="0">
              {selectedSnapshots.map(s => (
                <WrapItem key={s.id}>
                  <Tag size="sm" colorScheme="blue" variant="subtle" borderRadius="4px">
                    <TagLabel fontSize="11px">[{s.batch}] {s.name}</TagLabel>
                    <TagCloseButton onClick={() => onRemove(s.id)} />
                  </Tag>
                </WrapItem>
              ))}
            </Wrap>
          </>
        )}
      </Flex>
    </Box>
  );
}
