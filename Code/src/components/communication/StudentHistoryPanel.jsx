// components/communication/StudentHistoryPanel.jsx
import React from 'react';
import { Box, HStack, VStack, Text, Badge, Icon, Divider, SimpleGrid } from '@chakra-ui/react';
import { InboxArrowDownIcon } from '@heroicons/react/24/outline';

const TYPE_COLOR = { AW: 'orange', AP: 'red', LOA: 'blue' };
const STATUS_COLOR = { sent: '#16a34a', failed: '#dc2626', pending: '#d97706' };

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

export default function StudentHistoryPanel({ history, logs }) {
  if (!history || Object.keys(history).length === 0) return null;

  return (
    <Box
      border="1px solid #BFDBFE"
      borderRadius="8px"
      bg="#EFF6FF"
      p={4}
      mb={4}
    >
      <HStack mb={3} spacing={2}>
        <Icon as={InboxArrowDownIcon} boxSize={4} color="#3B82F6" />
        <Text fontSize="12px" fontWeight={700} color="#1E40AF" textTransform="uppercase" letterSpacing="0.05em">
          Communication History
        </Text>
      </HStack>

      {/* Type stat cards */}
      <SimpleGrid columns={Math.min(Object.keys(history).length, 3)} spacing={2} mb={3}>
        {Object.entries(history).map(([code, info]) => {
          const scheme = TYPE_COLOR[code] || 'gray';
          const lastDate = info.dates?.length ? fmtDate(info.dates[0]) : 'N/A';
          return (
            <Box key={code} bg="white" p={3} borderRadius="6px"
              border="1px solid" borderColor={`${scheme}.200`}>
              <HStack justify="space-between" mb={1}>
                <Badge colorScheme={scheme} variant="solid" fontSize="10px" borderRadius="4px">{code}</Badge>
                <Text fontSize="20px" fontWeight={800} color={`${scheme}.600`} lineHeight={1}>{info.count}</Text>
              </HStack>
              <Text fontSize="11px" color="#6B7280" fontWeight={500}>{info.label || code}</Text>
              <Text fontSize="10px" color="#9CA3AF">Last: {lastDate}</Text>
            </Box>
          );
        })}
      </SimpleGrid>

      {/* Log timeline */}
      {logs && logs.length > 0 && (
        <VStack align="stretch" spacing={0} divider={<Divider borderColor="#DBEAFE" />}>
          {logs.slice(0, 5).map(log => (
            <HStack key={log.id} py="6px" fontSize="11px" color="#4B5563">
              <Badge
                colorScheme={TYPE_COLOR[log.message_type_code] || 'gray'}
                variant="outline" fontSize="10px" borderRadius="4px"
                flexShrink={0}
              >
                {log.message_type_code}
              </Badge>
              <Text flex={1} isTruncated color="#374151">{log.email_subject}</Text>
              <Text
                fontWeight={600}
                color={STATUS_COLOR[log.delivery_status] || '#6B7280'}
                flexShrink={0}
              >
                {log.delivery_status}
              </Text>
              <Text color="#9CA3AF" flexShrink={0}>{fmtDate(log.sent_at)}</Text>
            </HStack>
          ))}
        </VStack>
      )}
    </Box>
  );
}
