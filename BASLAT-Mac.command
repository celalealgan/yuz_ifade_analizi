#!/bin/bash
cd "$(dirname "$0")"
echo "BILFEN Duvar baslatiliyor... Bu pencereyi KAPATMAYIN."
(sleep 1; open "http://localhost:8080/modules/01-yuz-ifadesi/") &
python3 -m http.server 8080
