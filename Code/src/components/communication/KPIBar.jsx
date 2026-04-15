// components/communication/KPIBar.jsx
// Single horizontal strip of 6 key metrics — enterprise-style.
import React, { useMemo } from 'react';
import { Box, Flex, HStack, Text, Icon, Divider } from '@chakra-ui/react';
import {
  UserGroupIcon, ClipboardDocumentListIcon, EnvelopeIcon,
  ExclamationTriangleIcon, CheckCircleIcon, ClockIcon,
} from '@heroicons/react/24/outline';

function KPIItem({ icon, value, label, color, ratio }) {
  return (
    <HStack spacing={3} flex={1} minW={0} px={4} py={3}>
      <Box
        p="7px"
        borderRadius="8px"
        bg={`${color}15`}
        flexShrink={0}
      >
        <Icon as={icon} boxSize={4} color={color} />
      </Box>
      <Box minW={0}>
        <Text fontSize="22px" fontWeight={800} color={color} lineHeight={1}>
          {value}
        </Text>
        <Text fontSize="11px" color="#6B7280" fontWeight={500} whiteSpace="nowrap">
          {label}
        </Text>
        {ratio != null && (
          <Text fontSize="10px" color="#9CA3AF">{ratio}</Text>
        )}
      </Box>
    </HStack>
  );
}

export default function KPIBar({ rows = [], batchCount = 0 }) {
  const metrics = useMemo(() => {
    const total      = rows.length;
    const contacted  = rows.filter(r => (r.comm_total || 0) > 0).length;
    const pending    = total - contacted;
    const emailsSent = rows.reduce((a, r) => a + (r.comm_total || 0), 0);
    const shortfalls = rows.filter(r => r.shortfall_comment).length;

    return { total, contacted, pending, emailsSent, shortfalls };
  }, [rows]);

  const items = [
    { icon: UserGroupIcon,            value: metrics.total,      label: 'Total Students',      color: '#2563EB' },
    { icon: ClipboardDocumentListIcon, value: batchCount,         label: 'Batches Loaded',      color: '#7C3AED' },
    { icon: EnvelopeIcon,             value: metrics.emailsSent, label: 'Emails Sent',          color: '#0891B2' },
    { icon: ExclamationTriangleIcon,  value: metrics.shortfalls, label: 'With Shortfalls',     color: '#EA580C',
      ratio: metrics.total ? `${Math.round((metrics.shortfalls / metrics.total) * 100)}% of total` : null },
    { icon: CheckCircleIcon,          value: metrics.contacted,  label: 'Contacted',            color: '#16A34A',
      ratio: metrics.total ? `${Math.round((metrics.contacted / metrics.total) * 100)}% reached` : null },
    { icon: ClockIcon,                value: metrics.pending,    label: 'Pending Contact',      color: '#D97706' },
  ];

  return (
    <Box
      bg="white"
      border="1px solid #E2E8F0"
      borderRadius="8px"
      mb={3}
      overflow="hidden"
    >
      <Flex>
        {items.map((item, i) => (
          <React.Fragment key={item.label}>
            <KPIItem {...item} />
            {i < items.length - 1 && (
              <Box alignSelf="stretch" py={3}>
                <Divider orientation="vertical" borderColor="#E2E8F0" />
              </Box>
            )}
          </React.Fragment>
        ))}
      </Flex>
    </Box>
  );
}
