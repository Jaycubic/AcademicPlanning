import { HStack, Tab, TabList, Tabs } from '@chakra-ui/react';

export default function StageTabs({ stages = [], activeStageKey, onChange }) {
  const tabIndex = stages.findIndex((stage) => stage.stage_key === activeStageKey);

  return (
    <Tabs index={tabIndex >= 0 ? tabIndex : 0} colorScheme="blue" variant="soft-rounded">
      <TabList overflowX="auto" flexWrap="wrap">
        {stages.map((stage) => (
          <Tab
            key={stage.stage_key}
            onClick={() => onChange?.(stage.stage_key)}
            whiteSpace="nowrap"
            px={4}
            py={2}
            fontSize="sm"
          >
            {stage.label ?? stage.stage_key}
          </Tab>
        ))}
      </TabList>
    </Tabs>
  );
}
