package com.astrosoftwaremoon.astrodeck;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Funciones nativas propias de AstroDeck (compartir pantalla, control y actualizaciones).
        registerPlugin(AstroNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
