// src/components/planning/workspace/FeedbackPanel.jsx
import {
  Box, Text, HStack, VStack, Badge, Accordion, AccordionItem,
  AccordionButton, AccordionPanel, AccordionIcon, Skeleton, Divider, Flex,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { facultyService } from '../../../services/planning/facultyService';
import { bandColor, formatAvg, trendIcon } from '../../../utils/planning/feedbackFormat';
import { Sparkline } from './Sparkline';

// Module-level cache
const detailCache = new Map();
const TTL = 10 * 60 * 1000;

/**
 * Detailed feedback panel — shown in FacultyPickerDetail and FeedbackDrawer.
 * Loads feedbackSummary lazily and caches for 10 min.
 */
export function FeedbackPanel({ facultyId, courseCode }) {
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!facultyId) return;
    const cached = detailCache.get(facultyId);
    if (cached && Date.now() - cached.ts < TTL) {
      setData(cached.data);
      return;
    }
    setIsLoading(true);
    facultyService.feedbackSummary(facultyId, { terms: 4 })
      .then((res) => {
        const d = res?.data ?? res;
        detailCache.set(facultyId, { data: d, ts: Date.now() });
        setData(d);
      })
      .catch(() => setData(null))
      .finally(() => setIsLoading(false));
  }, [facultyId]);

  if (!facultyId) return <Text fontSize="sm" color="gray.400">No faculty selected</Text>;
  if (isLoading) return (
    <VStack align="stretch" spacing={2}>
      <Skeleton height="32px" />
      <Skeleton height="20px" />
      <Skeleton height="20px" />
    </VStack>
  );
  if (!data) return <Text fontSize="sm" color="gray.400">No feedback data available</Text>;

  const avg = formatAvg(data.overall_avg, data.scale_max);
  const cs = bandColor(data.band);
  const { icon: tIcon, color: tColor } = trendIcon(data.trend);
  const sparkPoints = (data.term_rows ?? []).slice(-6).map((t) => t.avg ?? 0);

  // Course-specific match
  const courseMatch = courseCode && data.by_course?.find(
    (c) => c.course_code === courseCode
  );

  return (
    <VStack align="stretch" spacing={3} fontSize="sm">
      {/* Overall average */}
      <HStack spacing={3} align="center">
        <Badge colorScheme={cs} fontSize="lg" px={2} py={1} borderRadius="md">
          ★ {avg}
        </Badge>
        {data.trend && (
          <Text color={tColor} fontWeight="semibold" fontSize="xs">
            {data.trend === 'UP' ? '▲' : data.trend === 'DOWN' ? '▼' : '—'}
          </Text>
        )}
        <Text color="gray.500" fontSize="xs">
          {data.total_responses} responses · {data.total_terms} terms
        </Text>
      </HStack>

      {sparkPoints.length >= 2 && (
        <Box>
          <Sparkline points={sparkPoints} />
        </Box>
      )}

      {/* Course-specific highlight */}
      {courseCode && (
        <Box
          borderRadius="md"
          px={2} py={1.5}
          bg={courseMatch ? 'green.50' : 'gray.50'}
          borderLeft="3px solid"
          borderColor={courseMatch ? 'green.400' : 'gray.200'}
        >
          {courseMatch ? (
            <Text color="green.700" fontSize="xs">
              Taught {courseCode} in {courseMatch.terms} terms · avg {formatAvg(courseMatch.avg, data.scale_max)}
            </Text>
          ) : (
            <Text color="gray.500" fontSize="xs">Has not taught {courseCode}</Text>
          )}
        </Box>
      )}

      {/* Term rows */}
      {data.term_rows?.length > 0 && (
        <VStack align="stretch" spacing={0} fontSize="xs">
          {data.term_rows.slice(0, 4).map((t, i) => (
            <HStack key={i} justify="space-between" py={0.5}>
              <Text color="gray.600">{t.term}</Text>
              <HStack spacing={2}>
                <Text fontWeight="medium">{formatAvg(t.avg, data.scale_max)}</Text>
                <Text color="gray.400">{t.responses} resp</Text>
              </HStack>
            </HStack>
          ))}
        </VStack>
      )}

      <Text fontSize="2xs" color="gray.400" fontStyle="italic">
        Aggregated end-term scores only. Student comments are not shown.
      </Text>
    </VStack>
  );
}
