// src/components/planning/workspace/CreditSplitPopover.jsx
import {
  Popover, PopoverTrigger, PopoverContent, PopoverBody,
  VStack, HStack, Text, NumberInput, NumberInputField,
  Slider, SliderTrack, SliderFilledTrack, SliderThumb,
  Button, useDisclosure,
} from '@chakra-ui/react';
import { useState, useEffect } from 'react';
import { splitFor, clamp, isValidStep } from '../../../utils/planning/creditSplit';

/**
 * Popover with linked PF/SF credit inputs + slider.
 * Invariant: pf + sf = C.
 * Props: C (total credits), pfCredits, onApply({ pf, sf }), children (trigger)
 */
export function CreditSplitPopover({ C, pfCredits: initialPf, onApply, children }) {
  const { isOpen, onOpen, onClose } = useDisclosure();
  const [pf, setPf] = useState(initialPf ?? C);
  const sf = Math.round((C - pf) * 2) / 2;
  const isValid = isValidStep(pf) && isValidStep(sf) && pf >= 0.5 && sf >= 0;

  useEffect(() => { setPf(initialPf ?? C); }, [initialPf, C]);

  function handleApply() {
    if (isValid) {
      onApply({ pf, sf });
      onClose();
    }
  }

  return (
    <Popover isLazy placement="bottom" isOpen={isOpen} onOpen={onOpen} onClose={onClose}>
      <PopoverTrigger>{children}</PopoverTrigger>
      <PopoverContent w="220px" boxShadow="lg">
        <PopoverBody>
          <VStack spacing={3}>
            <Text fontSize="xs" color="gray.500">Total: {C} credits</Text>
            <HStack spacing={2} w="100%">
              <VStack spacing={0} flex={1}>
                <Text fontSize="2xs" color="gray.500">PF</Text>
                <NumberInput
                  size="sm"
                  value={pf}
                  onChange={(_, v) => setPf(clamp(v, 0.5, C - 0.5))}
                  step={0.5}
                  min={0.5}
                  max={C - 0.5}
                  precision={1}
                >
                  <NumberInputField />
                </NumberInput>
              </VStack>
              <VStack spacing={0} flex={1}>
                <Text fontSize="2xs" color="gray.500">SF</Text>
                <NumberInput
                  size="sm"
                  value={sf}
                  onChange={(_, v) => setPf(clamp(C - v, 0.5, C - 0.5))}
                  step={0.5}
                  min={0.5}
                  max={C - 0.5}
                  precision={1}
                >
                  <NumberInputField />
                </NumberInput>
              </VStack>
            </HStack>
            <Slider
              min={0.5}
              max={C - 0.5}
              step={0.5}
              value={pf}
              onChange={(v) => setPf(v)}
              colorScheme="blue"
            >
              <SliderTrack><SliderFilledTrack /></SliderTrack>
              <SliderThumb />
            </Slider>
            <Button size="xs" colorScheme="blue" w="100%" isDisabled={!isValid} onClick={handleApply}>
              Apply
            </Button>
          </VStack>
        </PopoverBody>
      </PopoverContent>
    </Popover>
  );
}
