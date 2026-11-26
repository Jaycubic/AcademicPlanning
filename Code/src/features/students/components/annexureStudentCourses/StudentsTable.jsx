// src/components/annexureStudentCourses/StudentsTable.jsx
import React from 'react';
import {
  Box, Table, Thead, Tbody, Tr, Th, Td, Text, Skeleton, Card, VStack, Stack,
  HStack, IconButton, Tooltip, Badge,
} from '@chakra-ui/react';
import { TableVirtuoso } from 'react-virtuoso';
import { EyeIcon } from '@heroicons/react/24/outline';
import { TOKENS } from '../../../../components/annexureStudentCourses/constants';

const COLS = 8;

const Shimmer = () => (
  <Box
    position="absolute" top={0} left="-150%" height="100%" width="150%"
    background="linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent)"
    animation="shimmer 2s infinite"
  />
);

const SkeletonRow = () => (
  <Tr>
    {[...Array(COLS)].map((_, i) => (
      <Td key={i} borderColor={TOKENS.cardBorder}>
        <Box position="relative" overflow="hidden" borderRadius="md">
          <Skeleton height="18px" />
          <Shimmer />
        </Box>
      </Td>
    ))}
  </Tr>
);

const SkeletonMobileCard = () => (
  <Card p={4} mb={4}>
    <VStack align="start" spacing={3}>
      <Skeleton height="16px" width="60%" />
      <Skeleton height="14px" width="80%" />
      <Skeleton height="14px" width="50%" />
    </VStack>
  </Card>
);

export default function StudentsTable({
  rows, isLoading, displayMode, onContextMenu, onViewDetails,
}) {
  if (displayMode !== 'desktop') {
    return (
      <Stack spacing={4} px={4} py={2}>
        {isLoading ? (
          [...Array(6)].map((_, i) => <SkeletonMobileCard key={i} />)
        ) : rows.length === 0 ? (
          <Text color={TOKENS.textMuted} textAlign="center" py={8}>No students found</Text>
        ) : (
          rows.map(record => (
            <Card
              key={record.student_id} bg="white" w="100%" p={4}
              onContextMenu={(e) => onContextMenu(e, record)}
            >
              <Stack direction="column" align="start" spacing={1.5}>
                <Text fontWeight="bold" color={TOKENS.titleColor}>{record.student_name || 'N/A'}</Text>
                <Text fontSize="sm" color={TOKENS.textMuted} fontFamily="mono">{record.student_id}</Text>
                <Text fontSize="sm" color={TOKENS.textMuted}>Batch: {record.batch || 'N/A'}</Text>
                <Text fontSize="sm" color={TOKENS.textMuted} noOfLines={1}>Dept: {record.departments || 'N/A'}</Text>
                <HStack spacing={3} pt={1}>
                  <Badge colorScheme="purple">{record.course_count} courses</Badge>
                  <Badge colorScheme="green">{record.core_credits} core credits</Badge>
                </HStack>
                <IconButton
                  icon={<EyeIcon className="h-4 w-4" />}
                  size="sm" variant="outline" colorScheme="blue" mt={2}
                  aria-label="View full details"
                  onClick={() => onViewDetails(record)}
                />
              </Stack>
            </Card>
          ))
        )}
      </Stack>
    );
  }

  return (
    <Box overflowX="auto">
      {isLoading ? (
        <Table>
          <Thead>
            <Tr style={{ background: TOKENS.gradientBg }}>
              {[...Array(COLS)].map((_, i) => (
                <Th key={i} color="white"><Skeleton height="18px" width="80%" /></Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {[...Array(8)].map((_, i) => <SkeletonRow key={i} />)}
          </Tbody>
        </Table>
      ) : (
        <TableVirtuoso
          data={rows}
          style={{ height: 'calc(100vh - 420px)', minHeight: '380px' }}
          components={{
            Table: ({ style, ...props }) => <Table {...props} style={{ ...style }} />,
            TableHead: Thead,
            TableRow: ({ item: record, ...props }) => (
              <Tr {...props} _hover={{ bg: TOKENS.hoverBg, cursor: 'context-menu' }}
                onContextMenu={(e) => onContextMenu(e, record)} />
            ),
            TableBody: React.forwardRef((props, ref) => <Tbody {...props} ref={ref} />),
            EmptyPlaceholder: () => (
              <Tr>
                <Td colSpan={COLS} textAlign="center" py={10} borderColor={TOKENS.cardBorder}>
                  <Text color={TOKENS.textMuted}>No students match the current filters</Text>
                </Td>
              </Tr>
            ),
          }}
          fixedHeaderContent={() => (
            <Tr style={{ background: TOKENS.gradientBg }}>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student ID</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Student Name</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Batch</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Department(s)</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white">Area(s)</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white" isNumeric>Courses</Th>
              <Th color="white" borderRight="1px solid white" borderBottom="1px solid white" isNumeric>Core Credits</Th>
              <Th color="white" borderBottom="1px solid white">Actions</Th>
            </Tr>
          )}
          itemContent={(index, record) => (
            <>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder}>
                <Text fontFamily="mono" fontSize="sm" color={TOKENS.textMuted}>{record.student_id || 'N/A'}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder}>
                <Text fontSize="sm" fontWeight={600} color={TOKENS.titleColor}>{record.student_name || 'N/A'}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder}>
                <Text fontSize="sm" color={TOKENS.textMuted}>{record.batch || 'N/A'}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder} maxW="220px">
                <Text fontSize="sm" color={TOKENS.textMuted} noOfLines={1} title={record.departments}>{record.departments || 'N/A'}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder} maxW="200px">
                <Text fontSize="sm" color={TOKENS.textMuted} noOfLines={1} title={record.areas}>{record.areas || 'N/A'}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder} isNumeric>
                <Text fontSize="sm" color={TOKENS.textMuted}>{record.course_count}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder} borderRight="1px solid" borderRightColor={TOKENS.cardBorder} isNumeric>
                <Text fontSize="sm" color={TOKENS.textMuted}>{record.core_credits}</Text>
              </Td>
              <Td borderColor={TOKENS.cardBorder}>
                <Tooltip label="View full details (or right-click the row)" hasArrow>
                  <IconButton
                    icon={<EyeIcon className="h-4 w-4" />}
                    variant="ghost" colorScheme="blue" size="sm"
                    aria-label="View full details"
                    onClick={() => onViewDetails(record)}
                  />
                </Tooltip>
              </Td>
            </>
          )}
        />
      )}
    </Box>
  );
}
