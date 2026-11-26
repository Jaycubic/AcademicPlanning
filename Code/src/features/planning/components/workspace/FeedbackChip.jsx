// src/components/planning/workspace/FeedbackChip.jsx
import { Badge, Box, Skeleton, Tag, Tooltip } from '@chakra-ui/react';
import { ArrowTrendingUpIcon, ArrowTrendingDownIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { bandColor, formatAvg, tooltipText } from '../../../../utils/planning/feedbackFormat';

/**
 * Compact feedback chip — shows ★ avg/scale with band colour and trend icon.
 * Clicking opens FeedbackDrawer for the given facultyId.
 */
export function FeedbackChip({ data, size = 'sm', scaleMax = 5, facultyId, onOpen }) {
  if (data === undefined) return <Skeleton height="20px" width="60px" borderRadius="full" />;

  const tip = tooltipText(data);
  const cs = bandColor(data?.band);
  const avg = data ? formatAvg(data.avg, data.scaleMax ?? scaleMax) : null;

  let TrendIcon = null;
  if (data?.trend === 'UP') TrendIcon = ArrowTrendingUpIcon;
  if (data?.trend === 'DOWN') TrendIcon = ArrowTrendingDownIcon;

  return (
    <Tooltip label={tip} hasArrow>
      <Tag
        colorScheme={cs}
        size={size}
        variant="subtle"
        cursor={facultyId && onOpen ? 'pointer' : 'default'}
        onClick={facultyId && onOpen ? () => onOpen(facultyId) : undefined}
        aria-label={tip}
        gap={1}
      >
        {data ? (
          <>
            <Box as="span">★ {avg}</Box>
            {TrendIcon && (
              <TrendIcon
                width={12}
                height={12}
                style={{ color: data.trend === 'UP' ? 'green' : 'red' }}
              />
            )}
          </>
        ) : (
          <Box as="span" color="gray.400">—</Box>
        )}
      </Tag>
    </Tooltip>
  );
}
