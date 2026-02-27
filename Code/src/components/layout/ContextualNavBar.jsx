// src/components/layout/ContextualNavBar.jsx
import React, { useMemo } from 'react'
import { Link as RouterLink, useLocation } from 'react-router-dom'
import {
    Box,
    Flex,
    HStack,
    Text,
    Icon,
    useColorModeValue,
    Container,
    IconButton,
    useColorMode,
} from '@chakra-ui/react'
import { MoonIcon, SunIcon } from '@heroicons/react/24/outline'
import { NAVIGATION_DATA } from '../../constants/navigation'
import { authService } from '../../services/authService'

const ContextualNavBar = () => {
    const location = useLocation()
    const user = authService.getCurrentUser()
    const role = user?.role

    const scrollRef = React.useRef(null)
    const activeTabRef = React.useRef(null)
    const { colorMode, toggleColorMode } = useColorMode()

    // Theme and Styling Hooks (Must be called before early return)
    const activePillBg = useColorModeValue(
        'linear-gradient(135deg, #1E3C72 0%, #2563eb 100%, #2A5298 50%)',
        'linear-gradient(135deg, #6B46C1 0%, #D53F8C 100%)' // Purple to Pink for Dark Mode
    )
    const barBg = useColorModeValue('rgba(255, 255, 255, 0.8)', 'rgba(26, 32, 44, 0.8)')
    const barBorder = useColorModeValue('gray.200', 'gray.700')
    const inactiveHoverBg = useColorModeValue('gray.50', 'whiteAlpha.100')
    const inactiveTextColor = useColorModeValue('gray.600', 'gray.400')
    const inactiveIconColor = useColorModeValue('gray.500', 'gray.500')
    const fadeColor = useColorModeValue('white', 'gray.800')

    // Find the active group based on current URL
    const activeGroup = useMemo(() => {
        return NAVIGATION_DATA.find(item => {
            if (item.type === 'group') {
                return item.children.some(child => location.pathname === child.href)
            }
            return false
        })
    }, [location.pathname])

    // Filter children based on user role
    const visibleChildren = useMemo(() => {
        if (!activeGroup || !role) return []
        return activeGroup.children.filter(child => child.roles.includes(role))
    }, [activeGroup, role])

    // Auto-scroll logic: Bring active tab into view
    React.useEffect(() => {
        if (activeTabRef.current && scrollRef.current && activeGroup) {
            const container = scrollRef.current
            const tab = activeTabRef.current

            const containerWidth = container.offsetWidth
            const tabWidth = tab.offsetWidth
            const tabOffset = tab.offsetLeft

            // Calculate center position
            const scrollPosition = tabOffset - (containerWidth / 2) + (tabWidth / 2)

            container.scrollTo({
                left: scrollPosition,
                behavior: 'smooth'
            })
        }
    }, [location.pathname, activeGroup])

    if (!activeGroup || visibleChildren.length === 0) return null

    return (
        <Container maxW="container.xl" pt={1.5} mt={2} px={[2, 4, 6]} mb={0}>
            <Box position="relative">
                {/* Left Fade Overlay */}
                <Box
                    position="absolute"
                    left="0"
                    top="0"
                    bottom="0"
                    w="40px"
                    bgGradient={`to-r, ${fadeColor}, transparent`}
                    zIndex={2}
                    pointerEvents="none"
                    borderRadius="full"
                />

                <Flex
                    bg={barBg}
                    boxShadow="xl"
                    borderRadius="24px"
                    px={4}
                    py={1.5}
                    align="center"
                    justify="center"
                    border="1px solid"
                    borderColor={barBorder}
                    backdropFilter="blur(16px)"
                    position="relative"
                    overflow="hidden"
                    w="100%"
                >
                    <HStack
                        ref={scrollRef}
                        spacing={1}
                        overflowX="auto"
                        sx={{
                            '&::-webkit-scrollbar': { display: 'none' },
                            msOverflowStyle: 'none',
                            scrollbarWidth: 'none'
                        }}
                        flex="1"
                        mr={4}
                    >
                        {visibleChildren.map((child) => {
                            const isActive = location.pathname === child.href
                            return (
                                <Box
                                    key={child.name}
                                    ref={isActive ? activeTabRef : null}
                                    as={RouterLink}
                                    to={child.href}
                                    position="relative"
                                    py={2.5}
                                    px={5}
                                    borderRadius="12px"
                                    transition="all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275)"
                                    bgGradient={isActive ? activePillBg : 'transparent'}
                                    boxShadow={isActive ? (useColorModeValue(
                                        '0 4px 12px rgba(37, 99, 235, 0.3)',
                                        '0 4px 12px rgba(213, 63, 140, 0.3)'
                                    )) : 'none'}
                                    _hover={!isActive ? {
                                        bg: inactiveHoverBg,
                                        transform: 'translateY(-2px)'
                                    } : {
                                        transform: 'scale(1.02)'
                                    }}
                                >
                                    <HStack spacing={2.5}>
                                        <Icon
                                            as={child.icon}
                                            boxSize={4.5}
                                            color={isActive ? 'white' : inactiveIconColor}
                                            transition="all 0.3s"
                                        />
                                        <Text
                                            fontSize="sm"
                                            fontWeight={isActive ? 'bold' : '600'}
                                            color={isActive ? 'white' : inactiveTextColor}
                                            whiteSpace="nowrap"
                                            transition="all 0.3s"
                                            letterSpacing="tight"
                                        >
                                            {child.name}
                                        </Text>
                                    </HStack>
                                </Box>
                            )
                        })}
                    </HStack>

                    {/* Theme Toggle Button - Positioned absolutely to the right to keep tabs centered */}
                    <IconButton
                        size="sm"
                        aria-label="Toggle Color Mode"
                        icon={colorMode === 'light' ? <MoonIcon className="h-4 w-4" /> : <SunIcon className="h-4 w-4" />}
                        onClick={toggleColorMode}
                        borderRadius="12px"
                        variant="ghost"
                        color={inactiveIconColor}
                        _hover={{ bg: inactiveHoverBg }}
                        flexShrink={0}
                        zIndex={5}
                        position="absolute"
                        right={4}
                    />
                </Flex>

                {/* Right Fade Overlay */}
                <Box
                    position="absolute"
                    right="0"
                    top="0"
                    bottom="0"
                    w="40px"
                    bgGradient={`to-l, ${fadeColor}, transparent`}
                    zIndex={2}
                    pointerEvents="none"
                    borderRadius="full"
                />
            </Box>
        </Container>
    )
}

export default ContextualNavBar
