// src/components/annexureStudentCourses/StatBreakdownCard.jsx
import React, { useMemo } from 'react';
import {
  Box, Flex, Text, Icon, Skeleton, Popover, PopoverTrigger, PopoverContent,
  PopoverArrow, PopoverBody, PopoverHeader, Portal, Button,
} from '@chakra-ui/react';
import { Virtuoso } from 'react-virtuoso';
import { TOKENS } from '../../../../components/annexureStudentCourses/constants';

const MAX_VISIBLE_ROWS = 4;

function BreakdownRow({ item, maxValue, accent, valueFormatter }) {
  const pct = maxValue > 0 ? Math.max(4, Math.round((item.value / maxValue) * 100)) : 0;
  return (
    <Box w="100%">
      <Flex justify="space-between" align="baseline" mb="2px">
        <Text fontSize="12.5px" color={TOKENS.titleColor} fontWeight={600} noOfLines={1} title={item.sublabel ? `${item.label} — ${item.sublabel}` : item.label}>
          {item.label}
        </Text>
        <Text fontSize="12.5px" color={TOKENS.textMuted} fontWeight={600} flexShrink={0} ml={2}>
          {valueFormatter ? valueFormatter(item.value) : item.value}
        </Text>
      </Flex>
      {item.sublabel && (
        <Text fontSize="11px" color={TOKENS.textFaint} noOfLines={1} mb="3px">{item.sublabel}</Text>
      )}
      <Box h="5px" w="100%" bg={accent.soft} borderRadius="full" overflow="hidden">
        <Box h="100%" borderRadius="full" bg={accent.solid} width={`${pct}%`} transition="width 0.3s ease" />
      </Box>
    </Box>
  );
}

export default function StatBreakdownCard({
  icon, accent, title, primaryValue, primaryCaption, breakdown = [],
  isLoading = false, valueFormatter, emptyLabel = 'No data for current filters',
}) {
  const maxValue = useMemo(() => breakdown.reduce((m, b) => Math.max(m, b.value), 0), [breakdown]);
  const visible = breakdown.slice(0, MAX_VISIBLE_ROWS);
  const remaining = breakdown.length - visible.length;

  return (
    <Box
      bg="white"
      borderRadius="10px"
      border="1px solid"
      borderColor={TOKENS.cardBorder}
      p={4}
      minW={0}
      flex={1}
      boxShadow="0 1px 2px rgba(15,23,42,0.04)"
    >
      <Flex align="center" gap={2} mb={3}>
        <Flex
          align="center" justify="center" boxSize="32px" borderRadius="8px"
          bg={accent.soft} color={accent.solid} flexShrink={0}
        >
          <Icon as={icon} boxSize={4.5} />
        </Flex>
        <Box minW={0}>
          <Text fontSize="11.5px" fontWeight={700} color={TOKENS.textMuted} textTransform="uppercase" letterSpacing="0.04em" noOfLines={1}>
            {title}
          </Text>
        </Box>
      </Flex>

      {isLoading ? (
        <>
          <Skeleton height="28px" width="70%" mb={3} borderRadius="6px" />
          <Skeleton height="10px" mb={2} borderRadius="full" />
          <Skeleton height="10px" mb={2} borderRadius="full" />
          <Skeleton height="10px" borderRadius="full" />
        </>
      ) : (
        <>
          <Flex align="baseline" gap={2} mb={1}>
            <Text fontSize="24px" fontWeight={800} color={TOKENS.titleColor} letterSpacing="-0.01em">
              {primaryValue}
            </Text>
          </Flex>
          {primaryCaption && (
            <Text fontSize="12px" color={TOKENS.textMuted} mb={3}>{primaryCaption}</Text>
          )}

          {breakdown.length === 0 ? (
            <Text fontSize="12.5px" color={TOKENS.textFaint} fontStyle="italic">{emptyLabel}</Text>
          ) : (
            <Box display="flex" flexDirection="column" gap="10px">
              {visible.map((item, idx) => (
                <BreakdownRow key={idx} item={item} maxValue={maxValue} accent={accent} valueFormatter={valueFormatter} />
              ))}
            </Box>
          )}

          {remaining > 0 && (
            <Popover placement="bottom-start" isLazy>
              <PopoverTrigger>
                <Button
                  variant="link" size="xs" mt={3} color={accent.text} fontWeight={700}
                  _hover={{ textDecoration: 'underline' }}
                >
                  +{remaining} more
                </Button>
              </PopoverTrigger>
              <Portal>
                <PopoverContent w="320px">
                  <PopoverArrow />
                  <PopoverHeader fontWeight={700} fontSize="13px" color={TOKENS.titleColor}>
                    {title} — full breakdown
                  </PopoverHeader>
                  <PopoverBody p={0}>
                    <Virtuoso
                      style={{ height: '280px', width: '100%' }}
                      data={breakdown}
                      itemContent={(index, item) => (
                        <Box px={4} py={2.5} borderBottom="1px solid" borderColor={TOKENS.cardBorder}>
                          <BreakdownRow item={item} maxValue={maxValue} accent={accent} valueFormatter={valueFormatter} />
                        </Box>
                      )}
                    />
                  </PopoverBody>
                </PopoverContent>
              </Portal>
            </Popover>
          )}
        </>
      )}
    </Box>
  );
}
