# AvelisMC Fullbright

Experimental renderer-only ARM64 enhancement. Defaults OFF. Toggle and intensity
are applied before gameplay on the next process launch. No potion, remote command
or anti-cheat bypass. It refuses activation unless a unique executable signature
is found. The UI distinguishes requested settings from native patch status.
The Android renderer must still be tested on the specific game version.

Technical signature reference: QYCottage/BedrockTools, commit 4e44324d215987e1bef5cbe249151c844b678d1d,
MIT license (https://github.com/QYCottage/BedrockTools). AvelisMC implementation
uses its own guarded startup integration, instruction encoding, and native UI.
