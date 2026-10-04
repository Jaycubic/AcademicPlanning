// src/components/planning/reports/ReportsTabs.jsx
import {
  Box,
  Flex,
  HStack,
  Button,
  Tag,
  TagLabel,
  Text,
} from '@chakra-ui/react';
import { TOKENS } from '../tokens';

export const ADMIN_TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'unique-courses', label: 'Unique Courses' },
  { id: 'sufficiency', label: 'Faculty Sufficiency' },
  { id: 'faculty-load', label: 'Faculty Load' },
  { id: 'faculty-list', label: 'Faculty List' },
  { id: 'parity', label: 'Parity' },
  { id: 'timetable', label: 'Timetable Readiness' },
  { id: 'activity', label: 'Activity' },
];

export const PLANNER_TABS = [
  { id: 'summary', label: 'Summary' },
  { id: 'sufficiency', label: 'Faculty Sufficiency' },
  { id: 'faculty-load', label: 'Faculty Load' },
];

export function ReportsTabs({
  activeTab,
  onTabChange,
  isAdmin = false,
  scopeDepartments = [],
}) {
  const tabs = isAdmin ? ADMIN_TABS : PLANNER_TABS;

  return (
    <Box mb={6}>
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={4}
        pb={2}
        borderBottom="1px solid"
        borderColor="#E2E8F0"
      >
        <HStack spacing={2} overflowX="auto" py={1} maxW="100%">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <Button
                key={tab.id}
                size="sm"
                variant={isActive ? 'solid' : 'ghost'}
                colorScheme={isActive ? 'blue' : 'gray'}
                bg={isActive ? 'blue.600' : 'transparent'}
                color={isActive ? 'white' : '#64748B'}
                _hover={{
                  bg: isActive ? 'blue.700' : '#F1F5F9',
                  color: isActive ? 'white' : '#1E293B',
                }}
                borderRadius="8px"
                fontWeight={isActive ? '600' : '500'}
                onClick={() => onTabChange(tab.id)}
                whiteSpace="nowrap"
              >
                {tab.label}
              </Button>
            );
          })}
        </HStack>

        {!isAdmin && scopeDepartments.length > 0 && (
          <HStack spacing={2}>
            <Text fontSize="xs" color="#64748B" fontWeight="500">
              Scope:
            </Text>
            <Tag size="sm" colorScheme="blue" variant="subtle" borderRadius="full">
              <TagLabel fontWeight="600">
                Showing: {scopeDepartments.map((d) => d.name || d.description || `Dept ${d.id}`).join(', ')}
              </TagLabel>
            </Tag>
          </HStack>
        )}
      </Flex>
    </Box>
  );
}
