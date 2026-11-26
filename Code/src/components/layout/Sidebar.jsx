// src/components/layout/Sidebar.jsx
import { NavLink, useNavigate, useLocation } from 'react-router-dom'
import {
  Box,
  VStack,
  Flex,
  Text,
  Icon,
  Image,
  Divider,
  useColorModeValue,
  Drawer,
  DrawerContent,
  DrawerOverlay,
  DrawerCloseButton,
  IconButton,
  useDisclosure,
  Tooltip,
  useBreakpointValue,
  Skeleton,
  useColorMode,
  Avatar,
} from '@chakra-ui/react'
import {
  Bars3Icon,
  SunIcon,
  MoonIcon,
  HomeIcon,
} from '@heroicons/react/24/outline'

import { authService } from '../../services/authService'
import { useState, useRef, useMemo } from 'react'
import { Portal } from '@chakra-ui/react'

import Logo from '../../assets/img/FLAME.png'
import { NAVIGATION_DATA, SECONDARY_NAVIGATION } from '../../constants/navigation'
import { isChildActive, pickLandingHref } from '../../constants/navUtils'

function Sidebar() {
  const cmv1 = useColorModeValue('linear-gradient(135deg, #1E3C72 0%, #2563eb 100%, #2A5298 50%)', 'linear(to-b, purple.700, pink.500)'); // hoisted: Rules of Hooks
  const cmv2 = useColorModeValue('blue.800', 'pink.600'); // hoisted: Rules of Hooks
  const cmv3 = useColorModeValue('linear(to-r, blue.500, blue.400)', 'linear(to-r, purple.600, pink.400)'); // hoisted: Rules of Hooks
  const cmv4 = useColorModeValue('linear(to-r, blue.300, blue.200)', 'linear(to-r, purple.500, pink.300)'); // hoisted: Rules of Hooks
  const cmv5 = useColorModeValue('whiteAlpha.700', 'whiteAlpha.700'); // hoisted: Rules of Hooks
  const cmv6 = useColorModeValue('white', 'white'); // hoisted: Rules of Hooks
  const navigate = useNavigate()
  const { colorMode, toggleColorMode } = useColorMode()
  const user = authService.getCurrentUser()

  // All hooks run before the signed-out early return (Rules of Hooks: same hooks on every render).
  const { isOpen, onOpen, onClose } = useDisclosure()
  const isDesktop = useBreakpointValue({ base: false, md: true })
  const [isCollapsed, setIsCollapsed] = useState(isDesktop)
  const timeoutRef = useRef(null)

  const sidebarWidth = useBreakpointValue({ base: '64px', md: '220px', lg: '240px' })
  const collapsedWidth = useBreakpointValue({ base: '64px', md: '64px', lg: '72px' })
  const iconSize = useBreakpointValue({ base: '20px', md: '20px', lg: '24px' })
  const fontSize = useBreakpointValue({ base: '12px', md: '14px' })
  const spacing = useBreakpointValue({ base: 1, md: 2, lg: 3 })
  const logoSize = useBreakpointValue({ base: '36px', md: '64px', lg: '72px' })
  const borderRadius = useBreakpointValue({ base: '20px', md: '24px' })
  const paddingX = useBreakpointValue({ base: 2, md: 3, lg: 4 })
  const margin = useBreakpointValue({ base: 3, md: 4, lg: 6 })

  const bgGradient = cmv1
  const borderColor = cmv2
  const activeItemBg = cmv3
  const hoverBg = cmv4
  const secondaryTextColor = cmv5
  const textColor = cmv6
  const iconColor = cmv6
  const activeTextColor = cmv6
  const activeIconColor = cmv6
  const activeIndicatorColor = cmv6

  const processedMainNav = useMemo(() => {
    if (!user?.role) return [{ name: 'Home', href: '/', icon: HomeIcon, roles: [] }]

    return NAVIGATION_DATA.filter((item) => {
      if (item.type === 'group') {
        return item.children.some(child => child.roles.includes(user.role))
      }
      return item.roles.includes(user.role)
    })
  }, [user?.role])

  const processedSecondaryNav = useMemo(() => {
    if (!user?.role) return []
    return SECONDARY_NAVIGATION.filter(item => item.roles.includes(user.role))
  }, [user?.role])

  if (!user) {
    return (
      <Box
        bgGradient={cmv1}
        backdropFilter="blur(12px)"
        color="white"
        py={spacing}
        px={paddingX}
        position="relative"
        transition="all 0.28s ease-in-out"
        w={sidebarWidth}
        borderRadius={borderRadius}
        boxShadow="xl"
        border="1px solid"
        borderColor={cmv2}
        h="100%"
        overflowY="auto"
        overflowX="hidden"
        sx={{
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        <Flex direction="column" minH="full">
          <Flex justify="center" align="center" mb={2}>
            <Skeleton height="72px" width="72px" borderRadius="lg" />
          </Flex>
          <VStack spacing={1} align='stretch' flex="1">
            {[...Array(6)].map((_, i) => (
              <Flex key={i} align="center" px={2} py={2} rounded="full">
                <Skeleton height="20px" width="20px" borderRadius="full" mr={3} />
                {isDesktop && <Skeleton height="16px" width="100px" />}
              </Flex>
            ))}
          </VStack>
        </Flex>
      </Box>
    );
  }


  const SidebarContent = ({ onClose: onDrawerClose = () => { }, isMobile = false }) => {
    const currentIsCollapsed = isCollapsed && !isMobile
    return (
      <Box
        bgGradient={bgGradient}
        backdropFilter="blur(12px)"
        color="white"
        py={spacing}
        px={currentIsCollapsed ? 2 : paddingX}
        position="relative"
        transition="all 0.28s ease-in-out"
        w={currentIsCollapsed ? collapsedWidth : sidebarWidth}
        borderRadius={borderRadius}
        boxShadow="xl"
        border="1px solid"
        borderColor={borderColor}
        onMouseEnter={!isMobile ? () => {
          if (timeoutRef.current) clearTimeout(timeoutRef.current)
          setIsCollapsed(false)
        } : undefined}
        onMouseLeave={!isMobile ? () => {
          timeoutRef.current = setTimeout(() => setIsCollapsed(true), 800)
        } : undefined}
        h="100%"
        overflowY="auto"
        overflowX="hidden"
        sx={{
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
        css={{ scrollBehavior: 'smooth', WebkitOverflowScrolling: 'touch' }}
      >
        <Flex direction="column" minH="full">
          <Flex justify="center" align="center" mb={2}>
            <Image
              boxSize={currentIsCollapsed ? '32px' : logoSize}
              src={Logo}
              alt="FLAME Logo"
              bg="white"
              borderRadius="lg"
              objectFit="contain"
              transition="transform 0.2s ease-in-out"
              _hover={{ transform: "scale(1.04)" }}
            />
          </Flex>

          <VStack spacing={1} align='stretch' flex="1">
            {!(currentIsCollapsed) && <Text fontSize="2xs" color={secondaryTextColor} textTransform="uppercase" letterSpacing="wider" mb={1} textAlign="center">Main Menu</Text>}

            <Box>
              {processedMainNav.map((item) => (
                <NavItem
                  key={item.name}
                  item={item}
                  onClose={onDrawerClose}
                  activeItemBg={activeItemBg}
                  hoverBg={hoverBg}
                  isCollapsed={currentIsCollapsed}
                  iconSize={iconSize}
                  fontSize={fontSize}
                  textColor={textColor}
                  iconColor={iconColor}
                  activeTextColor={activeTextColor}
                  activeIconColor={activeIconColor}
                  activeIndicatorColor={activeIndicatorColor}
                />
              ))}
            </Box>

            <Box mt="auto">
              <Divider my={spacing} borderColor={borderColor} opacity="0.5" />

              {/* Settings Item - Now part of the main reordered footer */}
              {processedSecondaryNav.filter(i => i.name === 'Settings').map(item => (
                <NavItem
                  key={item.name}
                  item={item}
                  isSecondary
                  onClose={onDrawerClose}
                  activeItemBg={activeItemBg}
                  hoverBg={hoverBg}
                  isCollapsed={currentIsCollapsed}
                  iconSize={iconSize}
                  fontSize={fontSize}
                  textColor={textColor}
                  iconColor={iconColor}
                  activeTextColor={activeTextColor}
                  activeIconColor={activeIconColor}
                  activeIndicatorColor={activeIndicatorColor}
                />
              ))}

              {!(currentIsCollapsed) && <Text fontSize="xs" color={secondaryTextColor} textTransform="uppercase" letterSpacing="wider" mb={spacing} mt={4}>Account</Text>}

              {/* User Profile Section (Compact) */}
              {!currentIsCollapsed && (
                <Flex align="center" px={3} py={2} mb={1}>
                  <Avatar size="xs" name={user?.username} src={user?.avatar} />
                  <VStack align="start" spacing={0} ml={2} overflow="hidden">
                    <Text fontSize="11px" fontWeight="bold" color={textColor} noOfLines={1}>
                      {user?.username}
                    </Text>
                    <Text fontSize="9px" color={secondaryTextColor} noOfLines={1}>
                      {user?.role}
                    </Text>
                  </VStack>
                </Flex>
              )}
              {currentIsCollapsed && (
                <Tooltip label={user?.username} placement="right">
                  <Flex justify="center" py={2}>
                    <Avatar size="xs" name={user?.username} src={user?.avatar} />
                  </Flex>
                </Tooltip>
              )}

              {/* Logout Item - Last in the footer */}
              {processedSecondaryNav.filter(i => i.name === 'Logout').map(item => (
                <NavItem
                  key={item.name}
                  item={item}
                  isSecondary
                  onClose={onDrawerClose}
                  activeItemBg={activeItemBg}
                  hoverBg={hoverBg}
                  isCollapsed={currentIsCollapsed}
                  iconSize={iconSize}
                  fontSize={fontSize}
                  textColor={textColor}
                  iconColor={iconColor}
                  activeTextColor={activeTextColor}
                  activeIconColor={activeIconColor}
                  activeIndicatorColor={activeIndicatorColor}
                />
              ))}
            </Box>
          </VStack>
        </Flex>
      </Box>
    )
  }

  const NavItem = ({ item, isSecondary = false, onClose, activeItemBg, hoverBg, isCollapsed, iconSize, fontSize, textColor, iconColor, activeTextColor, activeIconColor, activeIndicatorColor }) => {
    // Determine active state: for groups, active if any child is active
    const isActive = useMemo(() => {
      if (item.type === 'group') {
        return item.children.some(child => isChildActive(child, location.pathname))
      }
      return location.pathname === item.href
    }, [item, location.pathname])

    // Target href: for groups, take first child the current user can access using landing preference
    const targetHref = item.type === 'group'
      ? pickLandingHref(item, user?.role)
      : item.href

    const handleAction = () => {
      if (item.name === 'Logout') {
        authService.logout()
        navigate('/login')
      } else {
        navigate(targetHref)
      }
      onClose?.()
    }

    return (
      <Box
        as="button"
        w="full"
        display="block"
        textAlign="left"
        onClick={handleAction}
        position="relative"
        bgGradient={isActive ? activeItemBg : 'transparent'}
        transition="all 0.2s ease-in-out"
        rounded={isCollapsed ? 'full' : '12px'}
        _before={isActive ? {
          content: '""',
          position: 'absolute',
          top: '50%',
          transform: 'translateY(-50%)',
          bg: activeIndicatorColor,
          borderRadius: 'full',
          ...(isCollapsed ? { right: '-2px', width: '8px', height: '8px' } : { left: '0', width: '4px', height: '70%' })
        } : {}}
      >
        <Tooltip label={isCollapsed ? item.name : ''} placement="right">
          <Flex
            align="center"
            justify={isCollapsed ? 'center' : 'flex-start'}
            w="full"
            px={isCollapsed ? 2 : 3}
            py={2}
            transition="all 0.18s ease-in-out"
            _hover={{ bgGradient: hoverBg, transform: isCollapsed ? 'none' : 'translateX(6px)' }}
            opacity={isSecondary ? 0.9 : 1}
          >
            <Icon as={item.icon} boxSize={iconSize} flexShrink={0} color={isActive ? activeIconColor : iconColor} />
            {!isCollapsed && (
              <Text
                ml={3}
                fontSize={fontSize}
                fontWeight={isActive ? "bold" : "medium"}
                color={isActive ? activeTextColor : textColor}
                noOfLines={1}
                textAlign="left"
                flex="1"
              >
                {item.name}
              </Text>
            )}
          </Flex>
        </Tooltip>
      </Box>
    )
  }

  const MobileMenuButton = () => (
    <Portal>
      <IconButton
        display={{ base: 'flex', md: 'none' }}
        onClick={onOpen}
        variant="ghost"
        position="fixed"
        top="50px"
        left="16px"
        zIndex="13"
        icon={<Bars3Icon className="h-6 w-6" color={useColorModeValue('black', 'white')} />}
        aria-label="Open menu"
        _hover={{ bgGradient: useColorModeValue('linear(to-r, blue.300, blue.200)', 'linear(to-r, purple.500, pink.300)') }}
      />
    </Portal>
  )

  return (
    <>
      <MobileMenuButton />
      <Box
        as="aside"
        transition="all 0.2s"
        w={isCollapsed ? collapsedWidth : sidebarWidth}
        display={{ base: 'none', md: 'block' }}
        m={margin}
        h="calc(100vh - 2 * var(--chakra-space-4))"
        overflow="hidden"
      >
        <SidebarContent />
      </Box>

      <Box display={{ base: 'block', md: 'none' }}>
        <Drawer isOpen={isOpen} placement="left" onClose={onClose} size="md">
          <DrawerOverlay />
          <DrawerContent bg="transparent" pt={margin} pb={margin} pl={margin}>
            <DrawerCloseButton color="white" />
            <SidebarContent onClose={onClose} isMobile={true} />
          </DrawerContent>
        </Drawer>
      </Box>
    </>
  )
}

export default Sidebar
